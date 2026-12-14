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
    static let background = Color(red: 0.98, green: 0.98, blue: 0.975)
    static let ink = Color(red: 0.08, green: 0.08, blue: 0.08)
}

struct BrandMark: View {
    var size: CGFloat = 64
    var body: some View {
        Image("BrandMark").resizable().scaledToFit().frame(width: size, height: size)
            .accessibilityHidden(true)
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
            let time = reduceMotion ? 0 : context.date.timeIntervalSinceReferenceDate
            let breath = reduceMotion ? 1 : 1 + 0.035 * sin(time * .pi / 1.8)
            ZStack {
                Circle().stroke(AppStyle.ink.opacity(0.055), lineWidth: 1)
                if !reduceMotion {
                    Circle().trim(from: 0.03, to: 0.19)
                        .stroke(AppStyle.ink.opacity(0.24), style: StrokeStyle(lineWidth: 1.5, lineCap: .round))
                        .rotationEffect(.degrees(time.truncatingRemainder(dividingBy: 6) * 60))
                    Circle().fill(AppStyle.ink.opacity(0.3)).frame(width: 4, height: 4)
                        .offset(y: -size / 2)
                        .rotationEffect(.degrees(-time.truncatingRemainder(dividingBy: 9) * 40))
                }
                BrandMark(size: size * 0.52).scaleEffect(CGFloat(breath))
            }.frame(width: size, height: size)
        }.accessibilityHidden(true)
            .onAppear { visible = true }.onDisappear { visible = false }
    }
}

struct SecondaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.system(size: 16, weight: .medium))
            .frame(maxWidth: .infinity).padding(.vertical, 16)
            .foregroundStyle(AppStyle.ink.opacity(enabled ? 0.8 : 0.35))
            .background(.white.opacity(configuration.isPressed ? 0.6 : 1))
            .clipShape(RoundedRectangle(cornerRadius: 18))
            .overlay(RoundedRectangle(cornerRadius: 18).stroke(AppStyle.ink.opacity(0.06), lineWidth: 1))
            .scaleEffect(configuration.isPressed && !reduceMotion ? 0.985 : 1)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.15), value: configuration.isPressed)
    }
}

struct PrimaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.headline).frame(maxWidth: .infinity).padding(.vertical, 17)
            .foregroundStyle(.white).background(AppStyle.ink.opacity(enabled ? 1 : 0.35))
            .clipShape(RoundedRectangle(cornerRadius: 18))
            .scaleEffect(configuration.isPressed && !reduceMotion ? 0.98 : 1)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.15), value: configuration.isPressed)
    }
}

@MainActor
struct RootView: View {
    @EnvironmentObject private var browser: BrowserModel
    @Environment(\.scenePhase) private var phase
    @State private var language = RegionalLanguage.current
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @AppStorage("liveui.onboarding.completed.v1") private var completedGuide = false
    @State private var starting = true
    @State private var revealed = false
    @State private var showGuide = false
    @State private var confirmLogout = false
    @State private var devices = false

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
                .navigationTitle(browser.connection == nil ? "" : "Ulemi")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar(browser.connection == nil || !browser.workspaceReady || browser.workspaceError != nil ? .hidden : .visible, for: .navigationBar)
                .toolbar {
                    if browser.connection != nil {
                        ToolbarItem(placement: .navigationBarLeading) {
                            Button { browser.goBack() } label: { Image(systemName: "chevron.left") }
                                .accessibilityLabel(localText("Back", "返回"))
                        }
                        ToolbarItem(placement: .navigationBarTrailing) {
                            Menu {
                                Button { devices = true } label: { Label(localText("Devices & sensors", "设备与传感器"), systemImage: "sensor") }
                                Button { browser.imageTools = true } label: { Label(localText("View images", "查看图片"), systemImage: "photo") }
                                Button(localText("Permissions", "权限设置")) { MediaAccess.openSettings() }
                                Button { showGuide = true } label: { Label(localText("Quick tour", "快速上手"), systemImage: "sparkles") }
                                Button { browser.reload() } label: { Label(localText("Reload", "重新加载"), systemImage: "arrow.clockwise") }
                                if !browser.activeDownloads.isEmpty {
                                    Button(localText("Cancel download", "取消下载"), role: .destructive) { browser.cancelDownloads() }
                                }
                                Button(role: .destructive) { confirmLogout = true } label: {
                                    Label(localText("Sign out", "退出登录"), systemImage: "rectangle.portrait.and.arrow.right")
                                }
                            } label: { Image(systemName: "person.crop.circle") }
                            .accessibilityLabel(localText("Account", "账户"))
                        }
                    }
                }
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
        .sheet(isPresented: $devices) { DeviceAccessView(workspaceSink: browser.deviceWorkspaceSink()) }
        .sheet(item: $browser.share) { item in ShareSheet(url: item.url) }
        .fullScreenCover(isPresented: $showGuide) {
            OnboardingView {
                completedGuide = true
                showGuide = false
            }
        }
        .onChange(of: phase) { if $0 == .active { language = .current } }
        .onReceive(NotificationCenter.default.publisher(for: .NSSystemTimeZoneDidChange)) { _ in language = .current }
        .confirmationDialog(localText("Sign out?", "退出登录？"), isPresented: $confirmLogout, titleVisibility: .visible) {
            Button(localText("Sign out", "退出登录"), role: .destructive) { browser.signOut() }
        } message: { Text(localText("Your apps are saved. Sign in again to pick up where you left off.", "应用已经保存，重新登录后即可继续。")) }
        .onChange(of: browser.connection) { connection in
            if connection == nil { showGuide = false; devices = false }
            else if !starting && OnboardingPolicy.shouldPresent(signedIn: browser.authenticated, completed: completedGuide) { showGuide = true }
        }
        .onChange(of: browser.authenticated) { signedIn in
            if !starting && OnboardingPolicy.shouldPresent(signedIn: signedIn, completed: completedGuide) { showGuide = true }
        }
        .task {
            withAnimation(reduceMotion ? nil : .easeOut(duration: 0.36)) { revealed = true }
            try? await Task.sleep(nanoseconds: OnboardingPolicy.launchDelay(reduceMotion: reduceMotion))
            guard !Task.isCancelled else { return }
            finishLaunch()
        }
    }

    private func finishLaunch() {
        guard starting else { return }
        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.22)) { starting = false }
        showGuide = OnboardingPolicy.shouldPresent(signedIn: browser.authenticated, completed: completedGuide)
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("--preview-devices") {
            showGuide = false
            devices = true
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
                            BrandMotion(size: 90, active: !showGuide)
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
    @State private var devices = false
    @FocusState private var focused: Bool

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                VStack(alignment: .leading, spacing: 20) {
                    HStack(spacing: 13) { BrandMark(size: 37); Text("Ulemi").font(.system(size: 21, weight: .semibold, design: .rounded)).tracking(-0.5) }.padding(.bottom, 28)
                    Text(localText("Your workspace", "你的工作区")).font(.system(size: 38, weight: .semibold)).tracking(-1.5)
                    Text(localText("Sign in with your browser and paste the login code here, or use your workspace password.", "在浏览器完成登录后粘贴登录码，也可直接使用工作区密码。"))
                        .font(.body).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                }.padding(.bottom, 8)
                VStack(alignment: .leading, spacing: 14) {
                    SecureField(localText("Login code or workspace password", "登录码或工作区密码"), text: $password).textContentType(.password)
                        .focused($focused).submitLabel(.go)
                        .onSubmit { signIn() }
                        .accessibilityIdentifier("login-password")
                        .padding(18).background(.white, in: RoundedRectangle(cornerRadius: 18)).overlay(RoundedRectangle(cornerRadius: 18).stroke(AppStyle.ink.opacity(0.07), lineWidth: 1))
                    if let message = error ?? browser.message {
                        Text(message).font(.callout).foregroundStyle(.red)
                            .fixedSize(horizontal: false, vertical: true).accessibilityIdentifier("login-error")
                    }
                }.disabled(busy)
                VStack(spacing: 12) {
                    Button { signIn() } label: {
                        HStack(spacing: 10) {
                            if busy { ProgressView().tint(.white) }
                            Text(busy ? localText("Signing in…", "正在登录…") : localText("Sign in", "登录"))
                        }
                    }.buttonStyle(PrimaryButtonStyle())
                        .disabled(busy || password.isEmpty)
                        .accessibilityIdentifier("login-submit")
                    Link(destination: Connection.browserLoginURL) {
                        Text(localText("Google, GitHub or email", "Google、GitHub 或邮箱登录"))
                            .font(.body.weight(.medium))
                            .foregroundStyle(AppStyle.ink)
                            .multilineTextAlignment(.center)
                            .padding(.horizontal, 16)
                            .padding(.vertical, 12)
                            .frame(maxWidth: .infinity, minHeight: 54)
                            .background(.white, in: RoundedRectangle(cornerRadius: 18))
                            .overlay(RoundedRectangle(cornerRadius: 18).stroke(AppStyle.ink.opacity(0.12), lineWidth: 1))
                            .contentShape(RoundedRectangle(cornerRadius: 18))
                    }
                    .opacity(busy ? 0.5 : 1)
                    .disabled(busy)
                    .accessibilityIdentifier("login-browser")
                    Button(localText("Devices & sensors", "设备与传感器")) { devices = true }.frame(minHeight: 44)
                    Button(localText("View images", "查看图片")) { browser.imageTools = true }.frame(minHeight: 44)
                    if busy { Button(localText("Cancel", "取消")) { cancelLogin() }.frame(minHeight: 44) }
                }
            }.padding(.horizontal, 28).padding(.top, 48).padding(.bottom, 28)
                .frame(maxWidth: 440).frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(AppStyle.background)
        .sheet(isPresented: $devices) { DeviceAccessView() }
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

private struct GuideIllustration: View {
    let page: Int
    let active: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var phase
    @State private var visible = false
    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30.0, paused: reduceMotion || phase != .active || !visible || !active)) { context in
            let wave = reduceMotion ? 0 : sin(context.date.timeIntervalSinceReferenceDate * 1.5)
            ZStack {
                RoundedRectangle(cornerRadius: 28).fill(.white)
                    .frame(width: 220, height: 150).rotationEffect(.degrees(-5))
                    .offset(x: -10, y: 6)
                    .overlay(RoundedRectangle(cornerRadius: 28).stroke(AppStyle.ink.opacity(0.05), lineWidth: 1).frame(width: 220, height: 150).rotationEffect(.degrees(-5)).offset(x: -10, y: 6))
                VStack(alignment: .leading, spacing: 16) {
                    HStack { BrandMark(size: 23); Spacer(); Circle().fill(AppStyle.ink.opacity(0.1)).frame(width: 5, height: 5) }
                    if page == 0 {
                        Capsule().fill(AppStyle.ink.opacity(0.12)).frame(width: 126, height: 8)
                        Capsule().fill(AppStyle.ink.opacity(0.06)).frame(width: 86, height: 8)
                    } else if page == 1 {
                        HStack(alignment: .bottom, spacing: 8) {
                            ForEach(0..<4) { i in RoundedRectangle(cornerRadius: 5).fill(AppStyle.ink.opacity(0.12 + Double(i) * 0.12)).frame(width: 28, height: CGFloat(20 + i * 8) + CGFloat(wave) * 3) }
                        }.frame(height: 46)
                    } else {
                        HStack(spacing: 10) { ForEach(0..<3) { _ in RoundedRectangle(cornerRadius: 10).fill(AppStyle.ink.opacity(0.08)).frame(width: 44, height: 42) } }
                    }
                }.padding(24).frame(width: 220, height: 150).background(AppStyle.background, in: RoundedRectangle(cornerRadius: 24))
                    .overlay(RoundedRectangle(cornerRadius: 24).stroke(AppStyle.ink.opacity(0.10), lineWidth: 1))
                    .offset(x: 6, y: -5 + CGFloat(wave) * 3)
            }.frame(maxWidth: .infinity).accessibilityHidden(true)
        }.onAppear { visible = true }.onDisappear { visible = false }
    }
}

@MainActor
struct OnboardingView: View {
    let finish: () -> Void
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var page = 0
    private let pages: [(icon: String, title: String, body: String)] = [
        ("text.bubble", localText("Start with an idea.", "从一个想法开始。"), localText("Describe what you need. Plan a trip, organize your day, or explore your data.", "说说你想做什么，比如规划旅程、安排一天的日程，或分析数据。")),
        ("slider.horizontal.3", localText("Shape it as you go.", "边用边调整。"), localText("Keep the conversation going. Change the content, tools, and layout as your needs evolve.", "继续对话，随时调整内容、工具和布局。")),
        ("square.grid.2x2", localText("Pick up where you left off.", "随时回来继续。"), localText("Your apps stay in your workspace. Open one whenever you want to continue.", "应用会保存在工作区，打开就能继续使用。"))
    ]
    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text("Ulemi").font(.headline)
                Spacer()
                Button(localText("Skip", "跳过")) { finish() }.frame(minWidth: 44, minHeight: 44)
                    .accessibilityIdentifier("guide-skip")
            }.padding(.horizontal, 24)
            TabView(selection: $page) {
                ForEach(pages.indices, id: \.self) { index in
                    ScrollView {
                        VStack(alignment: .leading, spacing: 28) {
                            GuideIllustration(page: index, active: page == index).frame(height: 210)
                            Text(pages[index].title).font(.largeTitle.weight(.semibold))
                            Text(pages[index].body).font(.title3).foregroundStyle(.secondary)
                                .fixedSize(horizontal: false, vertical: true)
                        }.padding(.horizontal, 28).padding(.top, 40).padding(.bottom, 24)
                            .frame(maxWidth: 440).frame(maxWidth: .infinity)
                    }.tag(index)
                }
            }.tabViewStyle(.page(indexDisplayMode: .never))
            VStack(spacing: 22) {
                HStack(spacing: 8) {
                    ForEach(pages.indices, id: \.self) { index in
                        Capsule().fill(index == page ? AppStyle.ink : Color.gray.opacity(0.25))
                            .frame(width: index == page ? 24 : 7, height: 7)
                    }
                }.accessibilityElement(children: .ignore).accessibilityLabel(localText("Step \(page + 1) of 3", "共 3 步，第 \(page + 1) 步"))
                    .animation(reduceMotion ? nil : .easeInOut(duration: 0.25), value: page)
                Button {
                    if page == pages.count - 1 { finish() }
                    else { withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.22)) { page += 1 } }
                } label: { Text(page == pages.count - 1 ? localText("Get started", "开始使用") : localText("Continue", "继续")) }
                    .buttonStyle(PrimaryButtonStyle()).accessibilityIdentifier("guide-next")
            }.padding(.horizontal, 28).padding(.vertical, 24).frame(maxWidth: 440)
        }
        .background(AppStyle.background).foregroundStyle(AppStyle.ink).tint(AppStyle.ink)
        .interactiveDismissDisabled()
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
