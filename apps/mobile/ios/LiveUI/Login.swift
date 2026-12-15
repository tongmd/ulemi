import AuthenticationServices
import SwiftUI

/// Keep the system browser and its continuation alive together, including during presentation.
@MainActor
final class SystemAuthSession: NSObject, ASWebAuthenticationPresentationContextProviding {
    private var session: ASWebAuthenticationSession?
    private var completion: CheckedContinuation<URL, Error>?
    private var window: UIWindow?

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        window ?? ASPresentationAnchor()
    }

    func open(_ url: URL) async throws -> URL {
        guard Connection.personal(password: "").contains(url), session == nil,
              let anchor = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene })
                .first(where: { $0.activationState == .foregroundActive })?.keyWindow else {
            throw AppLoginFailure.provider
        }
        window = anchor
        return try await withTaskCancellationHandler {
            try Task.checkCancellation()
            return try await withCheckedThrowingContinuation { continuation in
                completion = continuation
                let sheet = ASWebAuthenticationSession(url: url, callbackURLScheme: "ulemi") { callback, error in
                    Task { @MainActor in
                        if let callback { self.finish(.success(callback)) }
                        else if (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin {
                            self.finish(.failure(CancellationError()))
                        } else { self.finish(.failure(AppLoginFailure.provider)) }
                    }
                }
                session = sheet
                sheet.presentationContextProvider = self
                if !sheet.start() { finish(.failure(AppLoginFailure.provider)) }
            }
        } onCancel: {
            Task { @MainActor in
                self.session?.cancel()
                self.finish(.failure(CancellationError()))
            }
        }
    }

    private func finish(_ result: Result<URL, Error>) {
        completion?.resume(with: result)
        completion = nil
        session = nil
        window = nil
    }
}

@MainActor
final class LoginModel: ObservableObject {
    @Published private(set) var step: LoginStep = .login
    @Published var email = ""
    @Published var password = ""
    @Published var code = ""
    @Published private(set) var busy = false
    @Published private(set) var error: String?
    @Published private(set) var google = false
    @Published private(set) var github = false
    @Published private(set) var canResend = false
    private(set) var resetting = false
    private var challenge: URLSession?
    private var cooldown: Task<Void, Never>?
    private var request: Task<Void, Never>?
    private var attempt = LoginAttempt()

    private var address: String { email.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var digits: String { code.trimmingCharacters(in: .whitespacesAndNewlines) }
    var canSubmit: Bool {
        switch step {
        case .login: return address.contains("@") && !password.isEmpty
        case .register, .reset: return address.contains("@")
        case .verify: return EmailCredentials.validCode(digits) && EmailCredentials.validPassword(password)
        case .workspace: return !password.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }
    }

    func loadOptions() async {
        guard let options = try? await LoginVerifier.options(), !Task.isCancelled else { return }
        google = options.google
        github = options.github
    }

    func open(_ destination: LoginStep) {
        guard !busy else { return }
        changeStep(destination)
    }

    private func changeStep(_ destination: LoginStep) {
        challenge?.invalidateAndCancel()
        challenge = nil
        cooldown?.cancel()
        password = ""
        code = ""
        error = nil
        resetting = destination == .reset
        step = destination
    }

    func submit(_ browser: BrowserModel) {
        guard canSubmit else { return }
        perform(browser) {
            switch self.step {
            case .register, .reset:
                try await self.startVerification()
                return nil
            case .verify:
                guard let session = self.challenge else { throw AppLoginFailure.otp }
                return try await LoginVerifier.verify(code: self.digits, password: self.password, session: session)
            case .login:
                return try await LoginVerifier.login(email: self.address, password: self.password)
            case .workspace:
                return try await LoginVerifier.signIn(self.password)
            }
        }
    }

    func provider(_ id: String, _ browser: BrowserModel) {
        guard step == .login, (id == "google" && google) || (id == "github" && github) else { return }
        perform(browser) {
            let challenge = MobileChallenge()
            let callback = try await SystemAuthSession().open(challenge.url(for: id))
            try Task.checkCancellation()
            return try await LoginVerifier.exchange(callback, challenge: challenge)
        }
    }

    func resend(_ browser: BrowserModel) {
        guard step == .verify, canResend else { return }
        perform(browser) {
            try await self.startVerification()
            return nil
        }
    }

    private func startVerification() async throws {
        let session = LoginVerifier.makeSession(emailChallenge: true)
        do {
            try await LoginVerifier.sendCode(to: address, purpose: resetting ? .reset : .register, session: session)
            try Task.checkCancellation()
        } catch {
            session.invalidateAndCancel()
            throw error
        }
        challenge?.invalidateAndCancel()
        challenge = session
        email = address
        code = ""
        step = .verify
        canResend = false
        cooldown?.cancel()
        cooldown = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 60_000_000_000)
            if !Task.isCancelled { self?.canResend = true }
        }
    }

    func cancel() {
        attempt.cancel()
        request?.cancel()
        request = nil
        busy = false
    }

    private func perform(_ browser: BrowserModel, operation: @escaping @MainActor () async throws -> Connection?) {
        guard !busy else { return }
        busy = true
        error = nil
        browser.message = nil
        let ticket = attempt.begin()
        request = Task {
            defer {
                if attempt.isCurrent(ticket) {
                    busy = false
                    request = nil
                }
            }
            do {
                try Task.checkCancellation()
                guard let candidate = try await operation(), !Task.isCancelled, attempt.isCurrent(ticket) else { return }
                try browser.accept(candidate)
                password = ""
                code = ""
                challenge?.invalidateAndCancel()
                cooldown?.cancel()
            } catch {
                guard !Task.isCancelled, attempt.isCurrent(ticket), !(error is CancellationError) else { return }
                if error as? AppLoginFailure == .conflict {
                    let reset = resetting
                    changeStep(.login)
                    self.error = reset
                        ? localText("No account uses this email yet. Create an account first.", "该邮箱还未注册，请先创建账号。")
                        : localText("This email is already registered. Sign in or reset your password.", "该邮箱已注册，请登录或重设密码。")
                } else if error is CredentialStore.StoreError {
                    self.error = localText("Unable to save your sign-in securely. Unlock your device and try again.", "无法安全保存登录信息。请解锁设备后重试。")
                } else { self.error = LoginFeedback.message(for: error) }
            }
        }
    }
}
