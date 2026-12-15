import Foundation
import CryptoKit

enum PhoneIssue: Error {
    case badRequest, permission, unavailable, busy, uncertain, changed
    case speechTap, speechPermission, speechUnavailable, speechEmpty
    var message: String {
        switch self {
        case .speechTap: return localText("Tap the microphone to start dictation.", "请轻点麦克风开始听写。")
        case .speechPermission: return localText("Allow Microphone and Speech Recognition in Settings, or try keyboard dictation.", "请在系统设置中允许麦克风和语音识别，或使用键盘听写。")
        case .speechUnavailable: return localText("Voice input is unavailable. Try keyboard dictation.", "语音输入暂时不可用，请试试键盘听写。")
        case .speechEmpty: return localText("No speech detected. Try again or use keyboard dictation.", "没听清，请重试或使用键盘听写。")
        case .badRequest: return localText("Please check the details and try again.", "请核对内容后重试。")
        case .permission: return localText("Allow access in phone connections first.", "请先在手机连接里允许访问。")
        case .unavailable: return localText("This action is unavailable on this device.", "当前设备暂时无法完成此操作。")
        case .busy: return localText("Finish the current action first.", "请先完成当前操作。")
        case .uncertain: return localText("Check the saved item on your phone before trying again.", "上次操作结果待核实，请先在手机上查看。")
        case .changed: return localText("Details changed. Please confirm the new request.", "操作内容已变更，请重新确认。")
        }
    }
}

enum PhonePolicy {
    private static func isShortcut(_ path: String) -> Bool {
        path.range(of: #"\A/mini/[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,95}/\z"#, options: .regularExpression) != nil
    }

    static func externalLink(_ path: String) -> URL? {
        guard isShortcut(path) || path.range(of: #"\A/auth/link/[a-f0-9]{64}\z"#, options: .regularExpression) != nil
        else { return nil }
        return URL(string: path, relativeTo: URL(string: Connection.defaultAddress))?.absoluteURL
    }

    static func workspace(_ url: URL?, connection: Connection) -> Bool {
        guard connection.isAppConnection, let url, connection.contains(url),
              let path = URLComponents(url: url, resolvingAgainstBaseURL: false)?.percentEncodedPath else { return false }
        return path == "/" || isShortcut(path)
    }

    static func allows(connection: Connection, scheme: String, host: String, port: Int, main: Bool,
                       frame: URL?, page: URL?, current: Bool) -> Bool {
        main && current && scheme == "https" && host.lowercased() == connection.url?.host?.lowercased()
            && (port == 0 || port == 443)
            && workspace(frame, connection: connection) && workspace(page, connection: connection)
    }

    static func requestID(_ value: Any?) -> Int? {
        guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID(),
              let id = value as? Int, (1...9_007_199_254_740_991).contains(id) else { return nil }
        return id
    }

    static func text(_ args: [String: Any], _ key: String, max: Int, empty: Bool = false) throws -> String {
        guard let raw = args[key] as? String, raw.count <= max, !raw.contains("\0") else { throw PhoneIssue.badRequest }
        let value = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard empty || !value.isEmpty else { throw PhoneIssue.badRequest }
        return value
    }

    static func dictationLanguage(_ args: [String: Any], tap: inout ContinuousClock.Instant?,
                                  now: ContinuousClock.Instant = .now) throws -> String {
        defer { tap = nil }
        guard let pressed = tap, pressed <= now, pressed.duration(to: now) < .seconds(2) else { throw PhoneIssue.speechTap }
        guard args.count == 1, let lang = args["lang"] as? String, lang == "zh-CN" || lang == "en-US"
        else { throw PhoneIssue.badRequest }
        return lang
    }

    static func phone(_ raw: String) throws -> String {
        let digits = raw.filter { !" -().\u{00a0}\u{202f}".contains($0) }
        guard digits.isEmpty || digits.range(of: #"\A\+?[0-9]{3,20}\z"#, options: .regularExpression) != nil
        else { throw PhoneIssue.badRequest }
        return digits
    }

    static func date(_ args: [String: Any], _ key: String) throws -> Date {
        let value = try text(args, key, max: 48)
        guard value.range(of: #"\A[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,9})?(Z|[+-][0-9]{2}:[0-9]{2})\z"#,
                          options: .regularExpression) != nil else { throw PhoneIssue.badRequest }
        let formatter = ISO8601DateFormatter()
        if value.contains(".") { formatter.formatOptions.insert(.withFractionalSeconds) }
        guard let result = formatter.date(from: value) else { throw PhoneIssue.badRequest }
        return result
    }

    static func interval(_ args: [String: Any]) throws -> DateInterval {
        let start = try date(args, "start"), end = try date(args, "end")
        guard start < end, end.timeIntervalSince(start) <= 31 * 86400 + 3600 else { throw PhoneIssue.badRequest }
        return DateInterval(start: start, end: end)
    }
}

// The phone serializes native writes. A reservation is durable before EventKit is
// called, so a restart in the middle of a write never silently replays it.
actor PhoneWrites {
    static let shared = PhoneWrites()
    private let folder: URL

    init(directory: URL = URL.applicationSupportDirectory.appendingPathComponent("PhoneReceipts", isDirectory: true)) {
        folder = directory
    }

    private func digest(_ fields: [String]) throws -> String {
        let data = try JSONEncoder().encode(fields)
        return SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    func perform(session: String, request: String, action: String, fields: [String],
                 save: @Sendable () throws -> String) throws -> String {
        try Task.checkCancellation()
        guard !request.isEmpty, request.utf8.count <= 256 else { throw PhoneIssue.badRequest }
        let key = try digest([session.hasPrefix("ua_") ? session : "owner", request])
        let file = folder.appendingPathComponent(key)
        let signature = try digest([action] + fields)
        let files = FileManager.default
        try files.createDirectory(at: folder, withIntermediateDirectories: true)
        if files.fileExists(atPath: file.path) {
            let receipt = try JSONDecoder().decode([String].self, from: Data(contentsOf: file))
            guard receipt.first == signature else { throw PhoneIssue.changed }
            guard receipt.count == 2 else { throw PhoneIssue.uncertain }
            return receipt[1]
        }
        try JSONEncoder().encode([signature]).write(to: file, options: [.withoutOverwriting, .completeFileProtection])
        // On an ambiguous native failure leave the reservation intact.
        do {
            let identifier = try save()
            try JSONEncoder().encode([signature, identifier]).write(to: file, options: [.atomic, .completeFileProtection])
            return identifier
        } catch let preflight as PhoneIssue {
            // A known preflight refusal occurs before submitting to EventKit.
            try files.removeItem(at: file)
            throw preflight
        } catch { throw PhoneIssue.uncertain }
    }
}
