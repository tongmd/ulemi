import AVFoundation
import Speech
import Contacts
import EventKit
import MessageUI
import UIKit
import WebKit

private enum PhoneAccess {
    static func agenda(_ entity: EKEntityType) -> String {
        let status = EKEventStore.authorizationStatus(for: entity)
        if status == .notDetermined { return "unknown" }
        if #available(iOS 17, *) {
            if status == .fullAccess { return "granted" }
            if status == .writeOnly { return "limited" }
        } else if status == .authorized { return "granted" }
        return "denied"
    }

    static var contacts: String {
        let status = CNContactStore.authorizationStatus(for: .contacts)
        if status == .notDetermined { return "unknown" }
        if status == .authorized { return "granted" }
        if #available(iOS 18, *), status == .limited { return "limited" }
        return "denied"
    }

    @MainActor static func status() -> [String: Any] {
        ["calendar": agenda(.event), "contacts": contacts, "sms": MFMessageComposeViewController.canSendText(),
         "reminders": agenda(.reminder) == "granted", "reminderPermission": agenda(.reminder), "maps": true]
    }

    // Only an explicit tap in the signed-in workspace may trigger a system prompt.
    @MainActor static func request(_ scope: String) async {
        if scope == "contacts" {
            if contacts == "unknown" { _ = try? await CNContactStore().requestAccess(for: .contacts) }
            return
        }
        let type: EKEntityType = scope == "reminders" ? .reminder : .event
        guard ["unknown", "limited"].contains(agenda(type)) else { return }
        let store = EKEventStore()
        if #available(iOS 17, *) {
            if type == .event { _ = try? await store.requestFullAccessToEvents() }
            else { _ = try? await store.requestFullAccessToReminders() }
        } else { _ = try? await store.requestAccess(to: type) }
    }

    // Keep synchronous framework lookups off the main actor. Only return the
    // requested fields; never return a raw contact, notes, or event attendees.
    static func search(_ name: String) async throws -> [[String: String]] {
        guard ["granted", "limited"].contains(contacts) else { throw PhoneIssue.permission }
        let fields: [CNKeyDescriptor] = [CNContactFormatter.descriptorForRequiredKeys(for: .fullName),
                                         CNContactPhoneNumbersKey as CNKeyDescriptor]
        let request = CNContactFetchRequest(keysToFetch: fields)
        request.predicate = CNContact.predicateForContacts(matchingName: name)
        var matches: [[String: String]] = []
        try CNContactStore().enumerateContacts(with: request) { contact, stop in
            let display = CNContactFormatter.string(from: contact, style: .fullName) ?? name
            for item in contact.phoneNumbers {
                guard let number = try? PhonePolicy.phone(item.value.stringValue), !number.isEmpty else { continue }
                let entry = ["name": display, "phone": number]
                if !matches.contains(entry) { matches.append(entry) }
                if matches.count >= 8 { stop.pointee = true; break }
            }
        }
        return matches
    }

    static func events(_ interval: DateInterval) async throws -> [[String: String]] {
        guard agenda(.event) == "granted" else { throw PhoneIssue.permission }
        let store = EKEventStore()
        let predicate = store.predicateForEvents(withStart: interval.start, end: interval.end, calendars: nil)
        let iso = ISO8601DateFormatter()
        let results = store.events(matching: predicate).filter { $0.status != .canceled }
        guard results.count <= 200 else { throw PhoneIssue.badRequest }
        return results.sorted { $0.startDate < $1.startDate }.map {
            ["title": $0.title ?? "", "start": iso.string(from: $0.startDate),
             "end": iso.string(from: $0.endDate), "location": $0.location ?? ""]
        }
    }

    static func add(title: String, interval: DateInterval, location: String) throws -> String {
        guard ["granted", "limited"].contains(agenda(.event)) else { throw PhoneIssue.permission }
        let store = EKEventStore()
        guard let target = store.defaultCalendarForNewEvents, target.allowsContentModifications
        else { throw PhoneIssue.unavailable }
        let event = EKEvent(eventStore: store)
        event.calendar = target
        event.title = title
        event.startDate = interval.start
        event.endDate = interval.end
        if !location.isEmpty { event.location = location }
        try store.save(event, span: .thisEvent)
        return event.calendarItemIdentifier
    }

    static func remind(title: String, at date: Date) throws -> String {
        guard agenda(.reminder) == "granted" else { throw PhoneIssue.permission }
        let store = EKEventStore()
        guard let target = store.defaultCalendarForNewReminders(), target.allowsContentModifications
        else { throw PhoneIssue.unavailable }
        let reminder = EKReminder(eventStore: store)
        reminder.calendar = target
        reminder.title = title
        var due = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .second], from: date)
        due.timeZone = .current
        reminder.dueDateComponents = due
        reminder.addAlarm(EKAlarm(absoluteDate: date))
        try store.save(reminder, commit: true)
        return reminder.calendarItemIdentifier
    }
}

@MainActor
final class PhoneBridge: NSObject, WKScriptMessageHandlerWithReply, WKScriptMessageHandler, @preconcurrency MFMessageComposeViewControllerDelegate {
    private let model: BrowserModel
    private let connection: Connection
    private let gestureWorld = WKContentWorld.world(name: "ulemi.trusted-input")
    private var gesture: ContinuousClock.Instant?
    private var voiceTap: ContinuousClock.Instant?
    private var dictation: PhoneDictation?
    private var connecting = false
    private var requests = [Int: Task<Void, Never>]()
    private weak var composer: MFMessageComposeViewController?
    private var smsReply: CheckedContinuation<String, Error>?

    init(model: BrowserModel, connection: Connection) {
        self.model = model
        self.connection = connection
    }

    func install(on config: WKWebViewConfiguration) {
        let controller = config.userContentController
        controller.addScriptMessageHandler(self, contentWorld: .page, name: "ulemiPhone")
        // The page world cannot post into this private world. Scripted clicks
        // and taps inside generated apps never arm a permission request.
        controller.add(self, contentWorld: gestureWorld, name: "ulemiTap")
        let script = """
        addEventListener('click', event => {
          if (event.isTrusted) webkit.messageHandlers.ulemiTap.postMessage(
            event.target?.closest?.('[data-dictate]') ? 'dictate' : null)
        }, {capture:true,passive:true})
        """
        controller.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentStart,
                                               forMainFrameOnly: true, in: gestureWorld))
    }

    func invalidate() {
        dictation?.cancel()
        dictation = nil
        voiceTap = nil
        for request in requests.values { request.cancel() }
        requests.removeAll()
        gesture = nil
        connecting = false
        composer?.dismiss(animated: false)
        finishSMS(.success("cancelled"))
    }

    private func accepts(_ message: WKScriptMessage, statusOnly: Bool = false) -> Bool {
        let origin = message.frameInfo.securityOrigin
        return PhonePolicy.allows(connection: connection, scheme: origin.protocol, host: origin.host, port: origin.port,
                                  main: message.frameInfo.isMainFrame, frame: message.frameInfo.request.url,
                                  page: message.webView?.url, current: model.connection == connection
                                   && message.webView != nil && model.webView === message.webView
                                   && (statusOnly || (model.workspaceReady && model.authenticated)))
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "ulemiTap", accepts(message) else { return }
        let mic = message.body as? String == "dictate"
        voiceTap = mic ? .now : nil
        gesture = mic ? nil : .now
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.name == "ulemiPhone", let body = message.body as? [String: Any],
              let id = PhonePolicy.requestID(body["id"]), let action = body["action"] as? String,
              let args = body["args"] as? [String: Any], accepts(message, statusOnly: action == "status")
        else { replyHandler(nil, "Unavailable"); return }
        // Always allow the authenticated document to stop its own microphone,
        // including while a system sheet is open or the request queue is full.
        if action == "dictate.stop" || action == "dictate.cancel" {
            voiceTap = nil
            let cancel = action == "dictate.cancel"
            let status = dictation == nil ? "idle" : (cancel ? "cancelled" : "stopping")
            if cancel { dictation?.cancel() } else { dictation?.stop() }
            replyHandler(["ok": true, "data": ["status": status]], nil)
            return
        }
        guard requests[id] == nil, requests.count < 12 else {
            replyHandler(["ok": false, "error": PhoneIssue.busy.message], nil)
            return
        }

        // A WebKit reply belongs to the requesting frame and document. No JS
        // source is constructed from user data, even for multiline messages.
        requests[id] = Task { @MainActor in
            defer { if !Task.isCancelled { requests[id] = nil } }
            do {
                try Task.checkCancellation()
                guard accepts(message, statusOnly: action == "status") else { throw PhoneIssue.permission }
                let data = try await handle(action, args)
                guard !Task.isCancelled, accepts(message, statusOnly: action == "status")
                else { replyHandler(nil, "Disconnected"); return }
                replyHandler(["ok": true, "data": data], nil)
                if action == "signOut" { dictation?.cancel(); model.signOut() }
            } catch {
                replyHandler(["ok": false, "error": (error as? PhoneIssue ?? .unavailable).message], nil)
            }
        }
    }

    private var deviceStatus: [String: Any] {
        var status = PhoneAccess.status()
        status["nativeLink"] = true
        status.merge(model.biometricStatus) { _, new in new }
        return status
    }

    private func handle(_ action: String, _ args: [String: Any]) async throws -> Any {
        if action == "status" { return deviceStatus }
        guard let webView = model.webView, let window = webView.window,
              window.windowScene?.activationState == .foregroundActive else { throw PhoneIssue.unavailable }
        switch action {
        case "dictate":
            let language = try PhonePolicy.dictationLanguage(args, tap: &voiceTap)
            guard dictation == nil, !connecting else { throw PhoneIssue.busy }
            let voice = PhoneDictation()
            dictation = voice
            defer { if dictation === voice { dictation = nil } }
            let text = try await voice.run(language: language, in: window) { [self] in
                model.webView === webView && webView.window === window && model.connection == connection
                    && model.authenticated && model.workspaceReady && PhonePolicy.workspace(webView.url, connection: connection)
            }
            if let text { return ["text": text] }
            return ["text": "", "cancelled": true]
        case "biometric", "linkAccount":
            guard !connecting else { throw PhoneIssue.busy }
            guard let tap = gesture, tap.duration(to: .now) < .seconds(5) else { throw PhoneIssue.permission }
            gesture = nil
            connecting = true
            defer { if !Task.isCancelled { connecting = false } }
            if action == "biometric" {
                guard let value = args["enabled"] as? NSNumber, CFGetTypeID(value) == CFBooleanGetTypeID()
                else { throw PhoneIssue.badRequest }
                try await model.setBiometric(value.boolValue)
                return deviceStatus
            }
            let path = try PhonePolicy.text(args, "path", max: 128)
            guard path.hasPrefix("/auth/link/"), let target = PhonePolicy.externalLink(path),
                  let url = URL(string: target.absoluteString + "?mobile=1") else { throw PhoneIssue.badRequest }
            let callback = try await SystemAuthSession().open(url)
            if callback.absoluteString == "ulemi://connect?error=1" { return ["cancelled": true] }
            guard callback.absoluteString.range(of: #"\Aulemi://connect\?code=[a-f0-9]{64}\z"#, options: .regularExpression) != nil
            else { throw PhoneIssue.badRequest }
            return ["code": String(callback.absoluteString.suffix(64))]
        case "connect":
            guard let scopes = args["scopes"] as? [String], !scopes.isEmpty, scopes.count <= 3,
                  scopes.allSatisfy({ ["calendar", "contacts", "reminders"].contains($0) })
            else { throw PhoneIssue.badRequest }
            guard !connecting else { throw PhoneIssue.busy }
            guard let tap = gesture, tap.duration(to: .now) < .seconds(5) else { throw PhoneIssue.permission }
            gesture = nil
            connecting = true
            defer { if !Task.isCancelled { connecting = false } }
            for scope in scopes {
                try Task.checkCancellation()
                guard model.connection == connection, model.webView === webView else { throw PhoneIssue.permission }
                await PhoneAccess.request(scope)
            }
            return deviceStatus
        case "contacts.find":
            let name = try PhonePolicy.text(args, "name", max: 80)
            guard name.contains(where: { $0.isLetter || $0.isNumber }) else { throw PhoneIssue.badRequest }
            return try await PhoneAccess.search(name)
        case "calendar.list":
            return try await PhoneAccess.events(PhonePolicy.interval(args))
        case "calendar.add":
            let interval = try PhonePolicy.interval(args)
            let title = try PhonePolicy.text(args, "title", max: 256)
            let location = args["location"] == nil ? "" : try PhonePolicy.text(args, "location", max: 512, empty: true)
            guard ["granted", "limited"].contains(PhoneAccess.agenda(.event)) else { throw PhoneIssue.permission }
            let id = try await PhoneWrites.shared.perform(session: connection.password,
                request: PhonePolicy.text(args, "requestId", max: 256), action: action,
                fields: [title, String(interval.start.timeIntervalSince1970), String(interval.end.timeIntervalSince1970), location]) {
                    try PhoneAccess.add(title: title, interval: interval, location: location)
                }
            return ["id": id]
        case "reminder":
            let start = try PhonePolicy.date(args, "start")
            let title = try PhonePolicy.text(args, "title", max: 256)
            guard PhoneAccess.agenda(.reminder) == "granted" else { throw PhoneIssue.permission }
            let id = try await PhoneWrites.shared.perform(session: connection.password,
                request: PhonePolicy.text(args, "requestId", max: 256), action: action,
                fields: [title, String(start.timeIntervalSince1970)]) {
                    try PhoneAccess.remind(title: title, at: start)
                }
            return ["id": id]
        case "sms":
            let phone = try PhonePolicy.phone(PhonePolicy.text(args, "phone", max: 48, empty: true))
            let body = try PhonePolicy.text(args, "body", max: 4000)
            return ["status": try await compose(phone, body, in: window)]
        case "share":
            let text = try PhonePolicy.text(args, "text", max: 32000)
            guard let root = window.rootViewController, root.presentedViewController == nil else { throw PhoneIssue.busy }
            let sheet = UIActivityViewController(activityItems: [text], applicationActivities: nil)
            sheet.popoverPresentationController?.sourceView = webView
            sheet.popoverPresentationController?.sourceRect = CGRect(x: webView.bounds.midX, y: webView.bounds.midY, width: 1, height: 1)
            root.present(sheet, animated: true)
        case "maps":
            var maps = URLComponents(string: "https://maps.apple.com/")!
            maps.queryItems = [URLQueryItem(name: "q", value: try PhonePolicy.text(args, "query", max: 512))]
            guard let url = maps.url, await UIApplication.shared.open(url) else { throw PhoneIssue.unavailable }
        case "openSafari":
            let path = try PhonePolicy.text(args, "path", max: 128)
            guard let url = PhonePolicy.externalLink(path), await UIApplication.shared.open(url) else { throw PhoneIssue.unavailable }
        case "settings": MediaAccess.openSettings()
        case "images": model.imageTools = true
        case "devices": model.devices = true
        case "signOut":
            guard let tap = gesture, tap.duration(to: .now) < .seconds(5) else { throw PhoneIssue.permission }
            gesture = nil
            return ["status": "accepted"]
        default: throw PhoneIssue.badRequest
        }
        return ["status": "opened"]
    }

    private func compose(_ phone: String, _ body: String, in window: UIWindow) async throws -> String {
        guard MFMessageComposeViewController.canSendText() else { throw PhoneIssue.unavailable }
        guard let root = window.rootViewController, root.presentedViewController == nil,
              smsReply == nil else { throw PhoneIssue.busy }
        return try await withCheckedThrowingContinuation { continuation in
            smsReply = continuation
            let sheet = MFMessageComposeViewController()
            composer = sheet
            sheet.isModalInPresentation = true
            sheet.messageComposeDelegate = self
            if !phone.isEmpty { sheet.recipients = [phone] }
            sheet.body = body
            root.present(sheet, animated: true)
        }
    }

    private func finishSMS(_ result: Result<String, Error>) {
        composer = nil
        let pending = smsReply
        smsReply = nil
        pending?.resume(with: result)
    }

    func messageComposeViewController(_ controller: MFMessageComposeViewController, didFinishWith result: MessageComposeResult) {
        guard controller === composer else { return }
        controller.dismiss(animated: true)
        switch result {
        case .sent: finishSMS(.success("sent"))
        case .cancelled: finishSMS(.success("cancelled"))
        default: finishSMS(.failure(PhoneIssue.unavailable))
        }
    }
}

// One instance per tap. The web page receives only the final text.
@MainActor
private final class PhoneDictation {
    private var reply: CheckedContinuation<String?, Error>?
    private var work: Task<Void, Never>?
    private var recognizer: SFSpeechRecognizer?
    private var recognition: SFSpeechRecognitionTask?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var engine: AVAudioEngine?
    private var observers: [NSObjectProtocol] = []
    private var restoreAudio: (() -> Void)?

    func run(language: String, in window: UIWindow, current: @escaping () -> Bool) async throws -> String? {
        try await withCheckedThrowingContinuation { reply in
            self.reply = reply
            cancelOn([UIApplication.didEnterBackgroundNotification, UIScene.didEnterBackgroundNotification,
                      UIApplication.protectedDataWillBecomeUnavailableNotification])
            work = Task {
                do {
                    try Task.checkCancellation()
                    guard await MediaAccess.request(.audio) else { throw PhoneIssue.speechPermission }
                    try await waitForForeground(window)
                    guard current() else { return cancel() }
                    let status = await withCheckedContinuation { continuation in
                        SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0) }
                    }
                    guard status == .authorized else { throw PhoneIssue.speechPermission }
                    try await waitForForeground(window)
                    guard current() else { return cancel() }
                    try start(language)
                    try await Task.sleep(for: .seconds(60))
                    stop()
                } catch {
                    if !Task.isCancelled { finish(.failure(error as? PhoneIssue ?? .speechUnavailable)) }
                }
            }
        }
    }

    // System permission sheets temporarily deactivate the scene. Start recording
    // only once the requesting workspace is back in the foreground.
    private func waitForForeground(_ window: UIWindow) async throws {
        try Task.checkCancellation()
        for _ in 0..<60 {
            switch window.windowScene?.activationState {
            case .foregroundActive: return
            case .foregroundInactive: try await Task.sleep(for: .milliseconds(50))
            default: throw PhoneIssue.speechUnavailable
            }
        }
        throw PhoneIssue.speechUnavailable
    }

    private func cancelOn(_ names: [Notification.Name]) {
        for name in names {
            observers.append(NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.cancel() }
            })
        }
    }

    private func start(_ language: String) throws {
        guard let speech = SFSpeechRecognizer(locale: Locale(identifier: language)),
              speech.isAvailable else { throw PhoneIssue.speechUnavailable }
        recognizer = speech
        let audio = AVAudioSession.sharedInstance()
        let old = (audio.category, audio.mode, audio.categoryOptions)
        try audio.setCategory(.record, mode: .measurement)
        restoreAudio = {
            try? audio.setActive(false, options: .notifyOthersOnDeactivation)
            try? audio.setCategory(old.0, mode: old.1, options: old.2)
        }
        try audio.setActive(true)
        guard audio.isInputAvailable else { throw PhoneIssue.speechUnavailable }
        let engine = AVAudioEngine(), input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { throw PhoneIssue.speechUnavailable }
        cancelOn([UIApplication.willResignActiveNotification, UIScene.willDeactivateNotification,
                  AVAudioSession.interruptionNotification, AVAudioSession.mediaServicesWereResetNotification])
        let stream = SFSpeechAudioBufferRecognitionRequest()
        stream.requiresOnDeviceRecognition = speech.supportsOnDeviceRecognition
        stream.shouldReportPartialResults = false
        stream.taskHint = .dictation
        request = stream
        recognition = speech.recognitionTask(with: stream) { [weak self] result, error in
            guard let result, result.isFinal else {
                if error != nil { Task { @MainActor in self?.finish(.failure(PhoneIssue.speechUnavailable)) } }
                return
            }
            let text = result.bestTranscription.formattedString.trimmingCharacters(in: .whitespacesAndNewlines)
            Task { @MainActor in self?.finish(text.isEmpty ? .failure(PhoneIssue.speechEmpty) : .success(text)) }
        }
        input.installTap(onBus: 0, bufferSize: 1024, format: format, block: Self.audioTap(stream))
        self.engine = engine
        engine.prepare()
        try engine.start()
    }

    // Audio taps run on the render thread. Never dispatch buffers through the UI.
    private nonisolated static func audioTap(_ stream: SFSpeechAudioBufferRecognitionRequest) -> AVAudioNodeTapBlock {
        { buffer, _ in stream.append(buffer) }
    }

    func stop() {
        guard reply != nil else { return }
        guard request != nil else { return cancel() }
        guard engine != nil else { return } // Already waiting for the final transcript.
        releaseMicrophone()
        work?.cancel()
        work = Task {
            try? await Task.sleep(for: .seconds(6))
            if !Task.isCancelled { finish(.failure(PhoneIssue.speechUnavailable)) }
        }
    }

    func cancel() { finish(.success(nil)) }

    private func releaseMicrophone() {
        if let engine {
            engine.stop()
            engine.inputNode.removeTap(onBus: 0)
            self.engine = nil
            request?.endAudio()
        }
        restoreAudio?()
        restoreAudio = nil
    }

    private func finish(_ result: Result<String?, Error>) {
        guard let reply else { return }
        self.reply = nil
        work?.cancel()
        work = nil
        observers.forEach(NotificationCenter.default.removeObserver)
        observers.removeAll()
        releaseMicrophone()
        recognition?.cancel()
        recognition = nil
        request = nil
        recognizer = nil
        reply.resume(with: result)
    }
}
