import SwiftUI
import WebKit
import LocalAuthentication

@main
@MainActor
struct LiveUIApp: App {
    @StateObject private var browser = BrowserModel()
    var body: some Scene { WindowGroup { RootView().environmentObject(browser).preferredColorScheme(.light) } }
}

@MainActor
final class BrowserModel: ObservableObject {
    @Published var connection: Connection?
    @Published private(set) var biometricEnabled = CredentialStore.protected
    @Published private var context: LAContext?
    private var cover: UIView?
    var locked: Bool { biometricEnabled && connection == nil }
    var unlocking: Bool { context != nil }

    init() {
        if !biometricEnabled { connection = CredentialStore.loadForApp() }
    }

    var biometricName: String? {
        let check = LAContext()
        guard check.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil) else { return nil }
        switch check.biometryType {
        case .faceID: return localText("Face ID", "面容 ID")
        case .touchID: return localText("Touch ID", "触控 ID")
        default: return nil
        }
    }

    var biometricStatus: [String: Any] {
        let name = biometricName
        var result: [String: Any] = ["biometricAvailable":name != nil, "biometricEnabled":biometricEnabled]
        result["biometricName"] = name
        return result
    }

    private func authenticate(_ prompt: String, then action: (LAContext) throws -> Void) async throws {
        guard context == nil, UIApplication.shared.applicationState == .active else { throw CancellationError() }
        let check = LAContext()
        check.localizedFallbackTitle = ""
        context = check
        defer {
            check.invalidate()
            if context === check { context = nil }
        }
        guard try await check.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: prompt),
              context === check, !Task.isCancelled, UIApplication.shared.applicationState != .background
        else { throw CancellationError() }
        check.interactionNotAllowed = true
        try action(check)
    }

    func setBiometric(_ enabled: Bool) async throws {
        guard let current = connection, authenticated, workspaceReady else { throw AppLoginFailure.unavailable }
        guard enabled != biometricEnabled else { return }
        let reason = enabled ? localText("Require authentication to open Ulemi", "打开 Ulemi 时验证身份")
                             : localText("Turn off the Ulemi app lock", "关闭 Ulemi 应用锁")
        try await authenticate(reason) { check in
            guard current == connection, authenticated, workspaceReady else { throw CancellationError() }
            try CredentialStore.setProtection(enabled, for: current, context: check)
            biometricEnabled = enabled
        }
    }

    func unlock() {
        guard locked, !unlocking else { return }
        message = nil
        Task {
            do {
                guard locked else { return }
                try await authenticate(localText("Unlock Ulemi", "解锁 Ulemi")) { check in
                    guard locked, let saved = CredentialStore.loadForApp(context: check) else {
                        throw CredentialStore.StoreError.failed
                    }
                    connection = saved
                }
            } catch {
                guard locked, !(error is CancellationError), (error as? LAError)?.code != .userCancel,
                      (error as? LAError)?.code != .appCancel else { return }
                message = localText("Couldn't unlock. Try again or sign in again.", "解锁失败，请重试或重新登录。")
            }
        }
    }

    func cancelUnlock() {
        context?.invalidate()
        context = nil
    }

    func protectScene(_ phase: ScenePhase) {
        if phase == .active {
            cover?.removeFromSuperview()
            cover = nil
            return
        }
        // Hide the workspace and presented native sheets from the app switcher.
        if biometricEnabled, cover == nil,
           let window = webView?.window ?? UIApplication.shared.connectedScenes
            .compactMap({ ($0 as? UIWindowScene)?.keyWindow }).first {
            let shield = UIView(frame: window.bounds)
            shield.backgroundColor = UIColor(AppStyle.background)
            shield.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            shield.accessibilityViewIsModal = true
            window.addSubview(shield)
            cover = shield
        }
        guard phase == .background else { return }
        cancelUnlock()
        guard biometricEnabled, connection != nil else { return }
        closeWorkspace()
        message = nil
    }

    @Published var message: String?
    @Published var imageTools = false
    @Published var devices = false
    @Published var mediaPermissionIssue: MediaPermissionIssue?
    @Published var loading = true
    @Published var workspaceReady = false
    @Published var authenticated = false
    @Published var workspaceError: String?
    @Published var canGoBack = false
    @Published var share: SharedFile?
    @Published var clearing = false
    weak var webView: WKWebView?
    var downloads: [ObjectIdentifier: URL] = [:]
    @Published var activeDownloads: [ObjectIdentifier: WKDownload] = [:]
    struct SharedFile: Identifiable { let id = UUID(); let url: URL }

    func goBack() {
        guard let webView else { return }
        webView.evaluateJavaScript("workspaceBack()") { result, _ in
            if result as? Bool != true, webView.canGoBack { webView.goBack() }
        }
    }
    func reload() {
        workspaceError = nil
        workspaceReady = false
        loading = true
        if let request = connection?.workspaceRequest { webView?.load(request) }
    }
    func cancelDownloads() {
        activeDownloads.values.forEach { $0.cancel { _ in } }
        activeDownloads.removeAll()
        downloads.removeAll()
        try? FileManager.default.removeItem(at: FileManager.default.temporaryDirectory.appendingPathComponent("LiveUI-Downloads"))
    }
    func signOut() {
        let current = connection
        disconnect()
        guard let current else { return }
        Task {
            do { try await LoginVerifier.revoke(current) }
            catch {
                if connection == nil {
                    message = localText("Signed out locally. Server sign-out could not be confirmed.", "已退出本机，服务器暂未确认注销。")
                }
            }
        }
    }
    private func closeWorkspace() {
        webView?.window?.rootViewController?.dismiss(animated: false)
        webView?.stopLoading()
        cancelDownloads()
        share = nil
        mediaPermissionIssue = nil
        devices = false
        imageTools = false
        connection = nil
        authenticated = false
        webView = nil
        workspaceReady = false
        workspaceError = nil
        loading = true
    }
    func disconnect(message: String? = nil) {
        cancelUnlock()
        clearing = true
        closeWorkspace()
        if CredentialStore.remove() {
            biometricEnabled = false
            self.message = message
        } else {
            biometricEnabled = true
            self.message = localText("Unlock your device and sign out again.", "请解锁设备后再次退出登录。")
        }
        URLCredentialStorage.shared.allCredentials.forEach { space, credentials in
            credentials.values.forEach { URLCredentialStorage.shared.remove($0, for: space) }
        }
        WKWebsiteDataStore.default().removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(),
                                                modifiedSince: .distantPast) { [weak self] in
            DispatchQueue.main.async { self?.clearing = false }
        }
    }
    func accept(_ candidate: Connection) throws {
        guard connection == nil, !locked, !clearing, candidate.isAppConnection else { throw AppLoginFailure.unavailable }
        try CredentialStore.save(candidate)
        workspaceReady = false
        workspaceError = nil
        loading = true
        connection = candidate
        authenticated = true
        message = nil
    }
}

enum AppStyle {
    static let background = Color(red: 0.973, green: 0.965, blue: 0.941)
    static let surface = Color.white
    static let field = Color(red: 0.961, green: 0.953, blue: 0.925)
    static let ink = Color(red: 0.118, green: 0.141, blue: 0.125)
    static let secondaryInk = Color(red: 0.400, green: 0.412, blue: 0.384)
    static let pine = Color(red: 0.169, green: 0.329, blue: 0.247)
    static let pinePressed = Color(red: 0.133, green: 0.271, blue: 0.200)
    static let pineMist = Color(red: 0.914, green: 0.945, blue: 0.925)
    static let border = Color(red: 0.169, green: 0.208, blue: 0.180).opacity(0.09)
    static let cardShadow = Color(red: 0.15, green: 0.19, blue: 0.16).opacity(0.055)
    static let danger = Color(red: 0.722, green: 0.231, blue: 0.196)
    static let dangerSurface = Color(red: 0.722, green: 0.231, blue: 0.196).opacity(0.08)
}

struct BrandMark: View {
    var size: CGFloat = 64
    var framed: Bool = false
    var body: some View {
        if framed {
            let rim = max(2.5, size * 0.026)
            ZStack {
                Circle()
                    .fill(
                        RadialGradient(
                            colors: [Color.white, AppStyle.background],
                            center: .center,
                            startRadius: size * 0.08,
                            endRadius: size * 0.56
                        )
                    )
                Image(uiImage: UIImage(named: "BrandMark") ?? UIImage())
                    .resizable()
                    .scaledToFit()
                    .frame(width: size * 0.84, height: size * 0.84)
            }
            .frame(width: size, height: size)
            .clipShape(Circle())
            .overlay(Circle().strokeBorder(Color.white, lineWidth: rim))
            .overlay(Circle().strokeBorder(AppStyle.border, lineWidth: 0.75))
            .shadow(color: AppStyle.cardShadow, radius: size * 0.14, x: 0, y: size * 0.06)
            .accessibilityHidden(true)
        } else {
            Image(uiImage: UIImage(named: "BrandMark") ?? UIImage())
                .resizable()
                .scaledToFit()
                .frame(width: size, height: size)
                .accessibilityHidden(true)
        }
    }
}

// The clock stops when hidden or backgrounded. Motion never represents completion.
struct BrandMotion: View {
    var size: CGFloat = 112
    var active = true
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var phase
    @State private var visible = false
    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30.0, paused: reduceMotion || phase != .active || !visible || !active)) { context in
            let time = reduceMotion ? 0.0 : context.date.timeIntervalSinceReferenceDate
            let breath = reduceMotion ? 1.0 : 1.0 + 0.024 * sin(time * .pi / 2.2)
            let haloScale = reduceMotion ? 1.0 : 1.0 + 0.03 * sin(time * .pi / 2.2)
            let medalSize = size * 0.86
            ZStack {
                Circle()
                    .fill(AppStyle.pineMist.opacity(0.65))
                    .frame(width: size, height: size)
                    .scaleEffect(CGFloat(haloScale))
                Circle()
                    .stroke(AppStyle.pine.opacity(0.12), lineWidth: 1.25)
                    .frame(width: size, height: size)
                if !reduceMotion {
                    Circle()
                        .trim(from: 0, to: 0.22)
                        .stroke(
                            AppStyle.pine.opacity(0.38),
                            style: StrokeStyle(lineWidth: 2, lineCap: .round)
                        )
                        .frame(width: size, height: size)
                        .rotationEffect(.degrees(time.truncatingRemainder(dividingBy: 5.5) * (360.0 / 5.5)))
                }
                BrandMark(size: medalSize, framed: true)
                    .scaleEffect(CGFloat(breath))
            }
            .frame(width: size, height: size)
        }
        .accessibilityHidden(true)
        .onAppear { visible = true }
        .onDisappear { visible = false }
    }
}

struct SecondaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    func makeBody(configuration: Configuration) -> some View {
        let pressed = configuration.isPressed
        configuration.label
            .font(.body.weight(.medium))
            .multilineTextAlignment(.center)
            .foregroundStyle(AppStyle.ink.opacity(enabled ? 0.88 : 0.38))
            .padding(.horizontal, 20)
            .padding(.vertical, 15)
            .frame(maxWidth: .infinity, minHeight: 52)
            .background(
                pressed ? AppStyle.field : AppStyle.surface,
                in: Capsule(style: .continuous)
            )
            .overlay(
                Capsule(style: .continuous)
                    .stroke(AppStyle.border, lineWidth: 1)
            )
            .scaleEffect(pressed && !reduceMotion ? 0.985 : 1)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.16), value: pressed)
    }
}

struct PrimaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    func makeBody(configuration: Configuration) -> some View {
        let pressed = configuration.isPressed
        configuration.label
            .font(.headline)
            .multilineTextAlignment(.center)
            .foregroundStyle(enabled ? Color.white : AppStyle.pine)
            .padding(.horizontal, 20)
            .padding(.vertical, 16)
            .frame(maxWidth: .infinity, minHeight: 54)
            .background(
                enabled ? (pressed ? AppStyle.pinePressed : AppStyle.pine) : AppStyle.pineMist,
                in: Capsule(style: .continuous)
            )
            .overlay(
                Capsule(style: .continuous)
                    .stroke(enabled ? Color.clear : AppStyle.pine.opacity(0.14), lineWidth: 1)
            )
            .shadow(
                color: enabled ? AppStyle.pine.opacity(pressed ? 0.08 : 0.18) : .clear,
                radius: pressed ? 4 : 10,
                x: 0,
                y: pressed ? 2 : 5
            )
            .scaleEffect(pressed && !reduceMotion ? 0.985 : 1)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.16), value: pressed)
    }
}

@MainActor
struct RootView: View {
    @EnvironmentObject private var browser: BrowserModel
    @Environment(\.scenePhase) private var phase
    @State private var language = RegionalLanguage.current
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var starting = true
    @State private var revealed = false

    var body: some View {
        ZStack {
            AppStyle.background.ignoresSafeArea()
            NavigationStack {
                Group {
                    if browser.clearing {
                        VStack(spacing: 28) { BrandMotion(); Text(localText("Signing out…", "正在退出…")).font(.callout).foregroundStyle(.secondary) }.frame(maxWidth: .infinity, maxHeight: .infinity)
                    } else if browser.locked {
                        LockedView()
                    } else if let connection = browser.connection {
                        workspace(connection)
                    } else { ConnectionView() }
                }
                .background(AppStyle.background)
                .toolbar(.hidden, for: .navigationBar)
                .safeAreaInset(edge: .bottom, spacing: 0) {
                    if browser.connection != nil, let message = browser.message {
                        HStack {
                            Text(message).font(.callout)
                            Spacer()
                            Button(localText("Dismiss", "关闭")) { browser.message = nil }.frame(minWidth: 44, minHeight: 44)
                        }.padding(.horizontal, 16).background(.regularMaterial)
                    }
                }
            }
            .opacity(starting ? 0 : 1)
            .accessibilityHidden(starting)
            if starting {
                VStack(spacing: 20) {
                    BrandMotion(size: 132)
                    Text("Ulemi").font(.system(size: 25, weight: .semibold, design: .rounded)).tracking(-0.7)
                }
                .scaleEffect(revealed || reduceMotion ? 1 : 0.94)
                .opacity(revealed || reduceMotion ? 1 : 0)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(AppStyle.background)
                .accessibilityElement(children: .combine)
                .transition(.opacity)
                .onTapGesture { finishLaunch() }
                .accessibilityAddTraits(.isButton)
                .accessibilityHint(localText("Tap to continue", "轻点继续"))
            }
        }
        .tint(AppStyle.ink)
        .fullScreenCover(isPresented: $browser.imageTools) { ImageToolsView() }
        .alert(item: $browser.mediaPermissionIssue) { issue in
            Alert(title: Text(localText("Media access", "媒体权限")), message: Text(issue.message),
                  primaryButton: .default(Text(localText("Open Settings", "打开设置")), action: MediaAccess.openSettings),
                  secondaryButton: .cancel(Text(localText("Not now", "暂不"))))
        }
        .sheet(isPresented: $browser.devices) { DeviceAccessView(workspaceSink: browser.deviceWorkspaceSink()) }
        .sheet(item: $browser.share) { item in ShareSheet(url: item.url) }
        .onAppear { setAwake(phase) }
        .onChange(of: phase) { phase in
            setAwake(phase)
            browser.protectScene(phase)
            if phase == .active { language = .current }
        }
        .onReceive(NotificationCenter.default.publisher(for: .NSSystemTimeZoneDidChange)) { _ in language = .current }
        .task {
            withAnimation(reduceMotion ? nil : .easeOut(duration: 0.36)) { revealed = true }
            try? await Task.sleep(nanoseconds: OnboardingPolicy.launchDelay(reduceMotion: reduceMotion))
            guard !Task.isCancelled else { return }
            finishLaunch()
        }
    }

    private func setAwake(_ phase: ScenePhase) {
        guard ProcessInfo.processInfo.arguments.contains("--ulemi-keep-awake") else { return }
        UIApplication.shared.isIdleTimerDisabled = phase == .active
    }

    private func finishLaunch() {
        guard starting else { return }
        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.22)) { starting = false }
        #if DEBUG
        if !browser.locked, ProcessInfo.processInfo.arguments.contains("--preview-devices") {
            browser.devices = true
        }
        #endif
    }

    private func workspace(_ connection: Connection) -> some View {
        ZStack {
            BrowserView(connection: connection, model: browser, language: language).id(language)
                .opacity(browser.workspaceReady && browser.workspaceError == nil ? 1 : 0)
                .accessibilityHidden(!browser.workspaceReady || browser.workspaceError != nil)
            if !browser.workspaceReady || browser.workspaceError != nil {
                VStack(spacing: 28) {
                    if let error = browser.workspaceError {
                        BrandMark(size: 58)
                        Text(error).font(.body).multilineTextAlignment(.center)
                        Button(localText("Try again", "重试")) { browser.reload() }.buttonStyle(PrimaryButtonStyle())
                        Button(localText("Back to sign in", "返回登录")) { browser.signOut() }.buttonStyle(SecondaryButtonStyle())
                    } else {
                        VStack(spacing: 16) {
                            BrandMotion(size: 90)
                            Text(localText("Opening workspace", "正在打开工作区"))
                                .font(.system(size: 13, design: .monospaced))
                                .foregroundStyle(.secondary)
                        }
                    }
                }.padding(28).frame(maxWidth: 360)
                    .frame(maxWidth: .infinity, maxHeight: .infinity).background(AppStyle.background)
            }
        }
        .animation(reduceMotion ? nil : .easeOut(duration: 0.22), value: browser.workspaceReady)
    }
}

@MainActor
struct ConnectionView: View {
    @EnvironmentObject private var browser: BrowserModel
    @StateObject private var model = LoginModel()
    @FocusState private var field: Field?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    private enum Field: Hashable { case email, password, code }

    private var activeMessage: String? {
        [model.error, browser.message].compactMap { $0 }.first { !$0.isEmpty }
    }

    var body: some View {
        let info = copy
        AuthScreen(
            title: info.title,
            subtitle: info.subtitle,
            back: model.step == .login ? nil : { open(.login) },
            backDisabled: model.busy
        ) {
            VStack(alignment: .leading, spacing: 10) { stepFields }
                .disabled(model.busy)
                .opacity(model.busy ? 0.72 : 1)
            if let message = activeMessage {
                authErrorBanner(message).accessibilityIdentifier("login-error")
            }
            actions(submitTitle: info.submit)
            if model.step == .login {
                loginLinks
                if model.google || model.github { oauthSection }
            }
        } footer: {
            if model.step == .login {
                Button(localText("Use a login code or workspace password", "使用登录码或工作区密码")) { open(.workspace) }
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(AppStyle.secondaryInk)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(minHeight: 44)
                    .padding(.top, 8)
                    .opacity(model.busy ? 0.45 : 1)
                    .disabled(model.busy)
                    .accessibilityIdentifier("login-workspace")
            }
        }
        .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: model.step)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.18), value: model.busy)
        .toolbar {
            ToolbarItemGroup(placement: .keyboard) {
                if field == .code {
                    Button(localText("Next", "下一步")) { field = .password }.foregroundStyle(AppStyle.pine)
                }
                Spacer()
                Button(localText("Done", "完成")) { field = nil }.fontWeight(.medium).foregroundStyle(AppStyle.pine)
            }
        }
        .onChange(of: model.step) { _ in field = nil }
        .task { await model.loadOptions() }
        .onDisappear { model.cancel() }
    }

    @ViewBuilder
    private var stepFields: some View {
        switch model.step {
        case .login:
            emailField(.next) { field = .password }
            passwordField(localText("Password", "密码"), contentType: .password)
        case .register, .reset:
            emailField(.send) { submit() }
        case .verify:
            if !model.email.isEmpty {
                Label(model.email, systemImage: "envelope")
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(AppStyle.pine)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
            let codePlaceholder = localText("6-digit code", "6 位验证码")
            TextField(codePlaceholder, text: $model.code, prompt: Text(codePlaceholder).foregroundColor(AppStyle.secondaryInk))
                .font(.body.monospacedDigit())
                .keyboardType(.numberPad)
                .textContentType(.oneTimeCode)
                .focused($field, equals: .code)
                .accessibilityIdentifier("login-code")
                .authFieldStyle(focused: field == .code)
            passwordField(localText("New password", "新密码"), contentType: .newPassword)
            Text(localText("Use 8–128 characters.", "请使用 8–128 位字符。"))
                .font(.footnote)
                .foregroundStyle(AppStyle.secondaryInk)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, 4)
        case .workspace:
            passwordField(localText("Login code or workspace password", "登录码或工作区密码"), contentType: .password)
        }
    }

    private func emailField(_ submitLabel: SubmitLabel, onSubmit: @escaping () -> Void) -> some View {
        let placeholder = localText("Email", "邮箱")
        return TextField(placeholder, text: $model.email, prompt: Text(placeholder).foregroundColor(AppStyle.secondaryInk))
            .textContentType(.username)
            .keyboardType(.emailAddress)
            .focused($field, equals: .email)
            .submitLabel(submitLabel)
            .onSubmit(onSubmit)
            .accessibilityIdentifier("login-email")
            .authFieldStyle(focused: field == .email)
    }

    private func passwordField(_ placeholder: String, contentType: UITextContentType) -> some View {
        SecureField(placeholder, text: $model.password, prompt: Text(placeholder).foregroundColor(AppStyle.secondaryInk))
            .textContentType(contentType)
            .focused($field, equals: .password)
            .submitLabel(.go)
            .onSubmit { submit() }
            .accessibilityIdentifier("login-password")
            .authFieldStyle(focused: field == .password)
    }

    private func actions(submitTitle: String) -> some View {
        VStack(spacing: 10) {
            authPrimaryButton(submitTitle, busy: model.busy, disabled: !model.canSubmit || model.busy, id: "login-submit", action: submit)
            if model.step == .workspace {
                Link(destination: Connection.browserLoginURL) {
                    Label(localText("Get a login code in browser", "用浏览器获取登录码"), systemImage: "arrow.up.right")
                        .authPill(tint: AppStyle.pine, fill: AppStyle.field, border: AppStyle.border, fullWidth: true)
                }
                .opacity(model.busy ? 0.5 : 1)
                .disabled(model.busy)
                .accessibilityIdentifier("login-browser")
            }
            if model.step == .verify {
                let canResend = model.canResend && !model.busy
                Button(model.canResend ? localText("Resend code", "重新发送验证码") : localText("Resend available soon", "稍后可重新发送")) {
                    field = nil
                    model.resend(browser)
                }
                .authPill(
                    tint: canResend ? AppStyle.pine : AppStyle.secondaryInk.opacity(0.7),
                    fill: canResend ? AppStyle.pineMist : AppStyle.field,
                    border: canResend ? AppStyle.pine.opacity(0.22) : AppStyle.border
                )
                .disabled(!canResend)
                .accessibilityIdentifier("login-resend")
            }
            if model.busy { authCancelButton(id: "login-cancel") { model.cancel() } }
        }
    }

    private var loginLinks: some View {
        let create = Button(localText("Create account", "创建账号")) { open(.register) }
            .font(.subheadline.weight(.medium)).foregroundStyle(AppStyle.pine)
            .frame(minHeight: 44).disabled(model.busy).accessibilityIdentifier("login-create")
        let forgot = Button(localText("Forgot password?", "忘记密码？")) { open(.reset) }
            .font(.subheadline).foregroundStyle(AppStyle.secondaryInk)
            .frame(minHeight: 44).disabled(model.busy).accessibilityIdentifier("login-forgot")
        return Group {
            if dynamicTypeSize >= .xxLarge { VStack(spacing: 0) { create; forgot } }
            else { HStack(spacing: 12) { create; Spacer(minLength: 8); forgot }.padding(.horizontal, 4) }
        }
        .opacity(model.busy ? 0.5 : 1)
    }

    private var oauthSection: some View {
        VStack(spacing: 10) {
            HStack(spacing: 12) {
                Rectangle()
                    .fill(AppStyle.border)
                    .frame(height: 1)
                Text(localText("or", "或"))
                    .font(.footnote)
                    .foregroundStyle(AppStyle.secondaryInk)
                    .fixedSize()
                Rectangle()
                    .fill(AppStyle.border)
                    .frame(height: 1)
            }
            .padding(.vertical, 2)
            if model.google { providerButton("google", localText("Continue with Google", "使用 Google 继续"), "login-google") }
            if model.github { providerButton("github", localText("Continue with GitHub", "使用 GitHub 继续"), "login-github") }
        }
    }

    private func providerButton(_ provider: String, _ title: String, _ id: String) -> some View {
        Button(title) { field = nil; model.provider(provider, browser) }
            .buttonStyle(SecondaryButtonStyle()).disabled(model.busy).accessibilityIdentifier(id)
    }

    private var copy: (title: String, subtitle: String?, submit: String) {
        switch model.step {
        case .login: return (localText("Hi, I'm Ulemi", "你好，我是 Ulemi"), nil, localText("Sign in", "登录"))
        case .register: return (localText("Create account", "创建账号"), localText("We'll email you a verification code.", "我们会向你的邮箱发送验证码。"), localText("Send code", "发送验证码"))
        case .reset: return (localText("Reset password", "重设密码"), localText("Enter your email to get a reset code.", "输入邮箱以接收重设验证码。"), localText("Send code", "发送验证码"))
        case .verify: return model.resetting
            ? (localText("Set new password", "设置新密码"), localText("Enter the code and choose a new password.", "输入验证码并设置新密码。"), localText("Reset password", "重设密码"))
            : (localText("Verify email", "验证邮箱"), localText("Enter the code from your email.", "输入邮箱收到的验证码。"), localText("Create account", "创建账号"))
        case .workspace: return (localText("Workspace login", "工作区登录"), localText("Paste a browser login code, or enter your workspace password.", "在浏览器获取登录码后粘贴，或输入工作区密码。"), localText("Sign in", "登录"))
        }
    }

    private func open(_ step: LoginStep) { field = nil; model.open(step) }
    private func submit() { guard model.canSubmit && !model.busy else { return }; field = nil; model.submit(browser) }
}

@MainActor
struct LockedView: View {
    @EnvironmentObject private var browser: BrowserModel
    @State private var confirmSignOut = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        AuthScreen(
            title: localText("Ulemi is locked", "Ulemi 已锁定"),
            subtitle: browser.biometricName != nil
                ? localText("Unlock to continue.", "解锁以继续使用。")
                : localText("Biometric unlock isn't available on this device. Sign in again to continue.", "此设备不支持生物识别解锁。请重新登录以继续。")
        ) {
            if let message = browser.message, !message.isEmpty { authErrorBanner(message) }
            VStack(spacing: 10) {
                if let biometric = browser.biometricName {
                    authPrimaryButton(localText("Unlock with \(biometric)", "使用 \(biometric) 解锁"), busy: browser.unlocking, disabled: browser.unlocking, id: "unlock-submit", action: browser.unlock)
                }
                if browser.unlocking { authCancelButton(id: "unlock-cancel", action: browser.cancelUnlock) }
                if browser.biometricName != nil { signInAgainButton.buttonStyle(SecondaryButtonStyle()) }
                else { signInAgainButton.buttonStyle(PrimaryButtonStyle()) }
            }
        } footer: { EmptyView() }
        .animation(reduceMotion ? nil : .easeOut(duration: 0.18), value: browser.unlocking)
        .alert(localText("Sign in again?", "重新登录？"), isPresented: $confirmSignOut) {
            Button(localText("Sign out", "退出登录"), role: .destructive, action: browser.signOut).accessibilityIdentifier("unlock-confirm")
            Button(localText("Cancel", "取消"), role: .cancel) {}
        } message: {
            Text(localText("This signs out on this device so you can sign in again.", "这会在本机退出登录，以便你重新登录。"))
        }
    }

    private var signInAgainButton: some View {
        Button(localText("Sign in again", "重新登录")) { confirmSignOut = true }
            .disabled(browser.unlocking).accessibilityIdentifier("unlock-signin")
    }
}

private struct AuthScreen<Card: View, Footer: View>: View {
    let title: String
    var subtitle: String? = nil
    var back: (() -> Void)? = nil
    var backDisabled = false
    @ViewBuilder let card: Card
    @ViewBuilder let footer: Footer

    var body: some View {
        GeometryReader { proxy in
            ScrollView {
                VStack(spacing: 0) {
                    Spacer(minLength: 14)
                    VStack(spacing: 8) {
                        BrandMark(size: back == nil ? 80 : 56, framed: true)
                        Text(title)
                            .font(.system(back == nil ? .title : .title2, design: .rounded).weight(.semibold))
                            .foregroundStyle(AppStyle.ink).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                        if let subtitle {
                            Text(subtitle)
                                .font(.subheadline).foregroundStyle(AppStyle.secondaryInk)
                                .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    .padding(.bottom, 14)
                    VStack(spacing: 12) { card }
                        .padding(18)
                        .background(AppStyle.surface, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 26, style: .continuous).stroke(AppStyle.border, lineWidth: 0.75))
                        .shadow(color: AppStyle.cardShadow, radius: 20, x: 0, y: 8)
                    footer
                    Spacer(minLength: 14)
                }
                .padding(.horizontal, 20)
                .frame(maxWidth: 420, minHeight: proxy.size.height)
                .frame(maxWidth: .infinity)
            }
            .scrollIndicators(.hidden).scrollDismissesKeyboard(.interactively)
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            if let back {
                HStack {
                    Button(action: back) {
                        Label(localText("Back", "返回"), systemImage: "chevron.left")
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(AppStyle.pine)
                            .frame(minWidth: 44, minHeight: 44, alignment: .leading)
                            .contentShape(Rectangle())
                    }
                    .disabled(backDisabled)
                    .opacity(backDisabled ? 0.45 : 1)
                    .accessibilityIdentifier("login-back")
                    Spacer()
                }
                .padding(.horizontal, 20)
                .padding(.top, 4)
                .frame(maxWidth: 420)
                .frame(maxWidth: .infinity)
                .background(AppStyle.background)
            }
        }
        .background(AppStyle.background)
    }
}

private func authPrimaryButton(_ title: String, busy: Bool, disabled: Bool, id: String, action: @escaping () -> Void) -> some View {
    Button(action: action) { if busy { ProgressView().tint(disabled ? AppStyle.pine : .white) } else { Text(title) } }
        .buttonStyle(PrimaryButtonStyle()).disabled(disabled)
        .accessibilityLabel(busy ? localText("Working", "处理中") : title)
        .accessibilityIdentifier(id)
}

private func authErrorBanner(_ message: String) -> some View {
    Text(message)
        .font(.callout).foregroundStyle(AppStyle.danger)
        .frame(maxWidth: .infinity, alignment: .leading).fixedSize(horizontal: false, vertical: true)
        .padding(.horizontal, 14).padding(.vertical, 10)
        .background(AppStyle.dangerSurface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
}

private func authCancelButton(id: String, action: @escaping () -> Void) -> some View {
    Button(localText("Cancel", "取消"), action: action)
        .font(.subheadline.weight(.medium)).foregroundStyle(AppStyle.secondaryInk)
        .frame(minHeight: 44).accessibilityIdentifier(id)
}

private extension View {
    func authFieldStyle(focused: Bool) -> some View {
        foregroundStyle(AppStyle.ink).tint(AppStyle.pine)
            .textInputAutocapitalization(.never).autocorrectionDisabled()
            .padding(.horizontal, 16).padding(.vertical, 13)
            .background(AppStyle.field, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(focused ? AppStyle.pine.opacity(0.65) : AppStyle.border, lineWidth: focused ? 1.5 : 1))
    }

    func authPill(tint: Color, fill: Color, border: Color, fullWidth: Bool = false) -> some View {
        font(.subheadline.weight(.medium)).foregroundStyle(tint).padding(.horizontal, 16)
            .frame(maxWidth: fullWidth ? .infinity : nil, minHeight: fullWidth ? 48 : 44)
            .background(fill, in: Capsule(style: .continuous))
            .overlay(Capsule(style: .continuous).stroke(border, lineWidth: 1))
    }
}

@MainActor
struct ShareSheet: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: [url], applicationActivities: nil)
    }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}
