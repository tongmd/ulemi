import SwiftUI
import WebKit

@main
@MainActor
struct LiveUIApp: App {
    @StateObject private var browser = BrowserModel()
    var body: some Scene { WindowGroup { RootView().environmentObject(browser).preferredColorScheme(.light) } }
}

@MainActor
final class BrowserModel: ObservableObject {
    @Published var connection = CredentialStore.loadForApp()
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
        guard let current = connection else { return }
        disconnect()
        Task {
            do { try await LoginVerifier.revoke(current) }
            catch {
                if connection == nil {
                    message = localText("Signed out locally. Server sign-out could not be confirmed.", "已退出本机，服务器暂未确认注销。")
                }
            }
        }
    }
    func disconnect(message: String? = nil) {
        clearing = true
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
        self.message = message
        CredentialStore.remove()
        URLCredentialStorage.shared.allCredentials.forEach { space, credentials in
            credentials.values.forEach { URLCredentialStorage.shared.remove($0, for: space) }
        }
        WKWebsiteDataStore.default().removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(),
                                                modifiedSince: .distantPast) { [weak self] in
            DispatchQueue.main.async { self?.clearing = false }
        }
    }
    func accept(_ candidate: Connection) throws {
        guard candidate.isAppConnection else { throw AppLoginFailure.unavailable }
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
            .foregroundStyle(Color.white.opacity(enabled ? 1 : 0.92))
            .padding(.horizontal, 20)
            .padding(.vertical, 16)
            .frame(maxWidth: .infinity, minHeight: 54)
            .background(
                enabled ? (pressed ? AppStyle.pinePressed : AppStyle.pine) : AppStyle.pine.opacity(0.38),
                in: Capsule(style: .continuous)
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
        if ProcessInfo.processInfo.arguments.contains("--preview-devices") {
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
    @State private var password = ""
    @State private var busy = false
    @State private var error: String?
    @State private var loginTask: Task<Void, Never>?
    @State private var attempt = LoginAttempt()
    @FocusState private var focused: Bool

    var body: some View {
        GeometryReader { proxy in
            ScrollView {
                VStack(spacing: 0) {
                    Spacer(minLength: 20)

                    VStack(spacing: 18) {
                        BrandMark(size: 108, framed: true)

                        VStack(spacing: 8) {
                            Text(localText("Hi, I'm Ulemi", "你好，我是 Ulemi"))
                                .font(.system(.title, design: .rounded).weight(.semibold))
                                .foregroundStyle(AppStyle.ink)
                                .multilineTextAlignment(.center)
                                .fixedSize(horizontal: false, vertical: true)

                            Text(localText("Paste a browser login code, or enter your workspace password.", "在浏览器获取登录码后粘贴，或输入工作区密码。"))
                                .font(.subheadline)
                                .foregroundStyle(AppStyle.secondaryInk)
                                .multilineTextAlignment(.center)
                                .lineSpacing(3)
                                .fixedSize(horizontal: false, vertical: true)
                                .padding(.horizontal, 12)
                        }
                    }
                    .padding(.bottom, 28)

                    VStack(spacing: 16) {
                        VStack(alignment: .leading, spacing: 12) {
                            SecureField(localText("Login code or workspace password", "登录码或工作区密码"), text: $password)
                                .font(.body)
                                .foregroundStyle(AppStyle.ink)
                                .tint(AppStyle.pine)
                                .textContentType(.password)
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()
                                .focused($focused)
                                .submitLabel(.go)
                                .onSubmit { signIn() }
                                .accessibilityIdentifier("login-password")
                                .padding(.horizontal, 16)
                                .padding(.vertical, 16)
                                .background(AppStyle.field, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                                .overlay(
                                    RoundedRectangle(cornerRadius: 16, style: .continuous)
                                        .stroke(focused ? AppStyle.pine.opacity(0.65) : AppStyle.border, lineWidth: focused ? 1.5 : 1)
                                )

                            if let message = error ?? browser.message {
                                Text(message)
                                    .font(.callout)
                                    .foregroundStyle(AppStyle.danger)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .fixedSize(horizontal: false, vertical: true)
                                    .padding(.horizontal, 14)
                                    .padding(.vertical, 11)
                                    .background(AppStyle.dangerSurface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                                    .accessibilityIdentifier("login-error")
                            }
                        }
                        .disabled(busy)

                        VStack(spacing: 12) {
                            Button { signIn() } label: {
                                HStack(spacing: 10) {
                                    if busy { ProgressView().tint(.white) }
                                    Text(busy ? localText("Signing in…", "正在登录…") : localText("Sign in", "登录"))
                                }
                            }
                            .buttonStyle(PrimaryButtonStyle())
                            .disabled(busy || password.isEmpty)
                            .accessibilityIdentifier("login-submit")

                            Link(destination: Connection.browserLoginURL) {
                                HStack(spacing: 6) {
                                    Text(localText("Google, GitHub or email", "Google、GitHub 或邮箱登录"))
                                        .multilineTextAlignment(.center)
                                        .fixedSize(horizontal: false, vertical: true)
                                    Image(systemName: "arrow.up.right")
                                        .font(.footnote.weight(.semibold))
                                        .accessibilityHidden(true)
                                }
                                .font(.subheadline.weight(.medium))
                                .foregroundStyle(AppStyle.pine)
                                .padding(.horizontal, 18)
                                .padding(.vertical, 14)
                                .frame(maxWidth: .infinity, minHeight: 50)
                                .background(AppStyle.field, in: Capsule(style: .continuous))
                                .overlay(Capsule(style: .continuous).stroke(AppStyle.border, lineWidth: 1))
                                .contentShape(Capsule(style: .continuous))
                            }
                            .opacity(busy ? 0.5 : 1)
                            .disabled(busy)
                            .accessibilityIdentifier("login-browser")

                            if busy {
                                Button(localText("Cancel", "取消")) { cancelLogin() }
                                    .font(.subheadline.weight(.medium))
                                    .foregroundStyle(AppStyle.secondaryInk)
                                    .frame(minHeight: 44)
                            }
                        }
                    }
                    .padding(22)
                    .background(AppStyle.surface, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: 28, style: .continuous)
                            .stroke(AppStyle.border, lineWidth: 0.75)
                    )
                    .shadow(color: AppStyle.cardShadow, radius: 22, x: 0, y: 10)

                    Spacer(minLength: 24)
                }
                .padding(.horizontal, 22)
                .frame(maxWidth: 420, minHeight: proxy.size.height)
                .frame(maxWidth: .infinity)
            }
            .scrollIndicators(.hidden)
            .scrollDismissesKeyboard(.interactively)
        }
        .background(AppStyle.background)
        .onDisappear { cancelLogin() }
    }

    private func cancelLogin() {
        attempt.cancel()
        loginTask?.cancel()
        loginTask = nil
        busy = false
    }
    private func signIn() {
        guard !busy, !password.isEmpty else { return }
        focused = false
        busy = true; error = nil; browser.message = nil
        let ticket = attempt.begin()
        let input = password
        loginTask = Task {
            do {
                let candidate = try await LoginVerifier.signIn(input)
                try Task.checkCancellation()
                guard attempt.isCurrent(ticket) else { return }
                try browser.accept(candidate)
                password = ""
            } catch {
                guard !Task.isCancelled, attempt.isCurrent(ticket) else { return }
                if error is CredentialStore.StoreError {
                    self.error = localText("Your sign-in could not be saved securely. Unlock your device and try again.", "无法安全保存登录信息。请解锁设备后重试。")
                } else { self.error = LoginFeedback.message(for: error) }
            }
            guard attempt.isCurrent(ticket) else { return }
            busy = false
            loginTask = nil
        }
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
