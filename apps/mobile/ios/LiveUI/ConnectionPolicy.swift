import Foundation

struct Connection: Codable, Equatable {
    static let defaultAddress = "https://ulemi.pages.dev/"
    static let browserLoginURL = URL(string: defaultAddress + "login?device=1")!
    static func personal(password: String) -> Connection {
        Connection(address: defaultAddress, username: "stone", password: password, realm: "Ulemi")
    }

    let address: String
    let username: String
    let password: String
    let realm: String

    var url: URL? { Self.validURL(address) }
    static func validURL(_ address: String) -> URL? {
        guard let parts = URLComponents(string: address), parts.scheme?.lowercased() == "https",
              let host = parts.host, !host.isEmpty, parts.user == nil, parts.password == nil,
              parts.query == nil, parts.fragment == nil,
              parts.port == nil || (1...65535).contains(parts.port!) else { return nil }
        return parts.url
    }
    func contains(_ candidate: URL) -> Bool {
        guard let base = url else { return false }
        return candidate.user == nil && candidate.password == nil
            && candidate.scheme?.lowercased() == "https" && candidate.host?.lowercased() == base.host?.lowercased()
            && (candidate.port ?? 443) == (base.port ?? 443)
    }
    func accepts(host: String, port: Int, protocolName: String?, realm: String?, method: String, failures: Int) -> Bool {
        guard let base = url else { return false }
        return failures == 0 && method == NSURLAuthenticationMethodHTTPBasic && protocolName?.lowercased() == "https"
            && host.lowercased() == base.host?.lowercased() && port == (base.port ?? 443) && realm == self.realm
    }
    func accepts(_ challenge: URLAuthenticationChallenge) -> Bool {
        let space = challenge.protectionSpace
        return accepts(host: space.host, port: space.port, protocolName: space.protocol,
                       realm: space.realm, method: space.authenticationMethod, failures: challenge.previousFailureCount)
    }
    var credential: URLCredential { URLCredential(user: username, password: password, persistence: .none) }
}

extension Connection {
    var isAppConnection: Bool { self == .personal(password: password) }

    var workspaceRequest: URLRequest? {
        guard isAppConnection, let url else { return nil }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData)
        request.setValue("Basic " + Data("\(username):\(password)".utf8).base64EncodedString(), forHTTPHeaderField: "Authorization")
        return request
    }

    static func loginCode(_ value: String) throws -> String? {
        let code = value.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        guard code.hasPrefix("UM-") else { return nil }
        guard code.count == 13, code.dropFirst(3).allSatisfy({ "23456789ABCDEFGHJKLMNPQRSTUVWXYZ".contains($0) }) else {
            throw AppLoginFailure.code
        }
        return code
    }
}

enum RegionalLanguage: String {
    case zh, en

    static var current: Self {
        resolve(preferred: Locale.preferredLanguages.first ?? "en",
                region: Locale.autoupdatingCurrent.region?.identifier,
                zone: TimeZone.autoupdatingCurrent.identifier)
    }

    static func resolve(preferred: String, region: String?, zone: String) -> Self {
        let language = Locale(identifier: preferred)
        let chineseRegions = ["CN", "HK", "MO", "TW"]
        let chineseZones = ["Asia/Shanghai", "Asia/Chongqing", "Asia/Urumqi", "Asia/Harbin",
                            "Asia/Hong_Kong", "Asia/Macau", "Asia/Taipei"]
        if ["zh", "yue"].contains(language.language.languageCode?.identifier ?? "")
            || chineseRegions.contains(region ?? "")
            || chineseRegions.contains(language.region?.identifier ?? "")
            || chineseZones.contains(zone) { return .zh }
        return .en
    }

    var userAgent: String { "UlemiMobile/1 UlemiLocale/\(rawValue)" }
}

func localText(_ english: String, _ chinese: String) -> String {
    RegionalLanguage.current == .zh ? chinese : english
}

enum OnboardingPolicy {
    static func launchDelay(reduceMotion: Bool) -> UInt64 { reduceMotion ? 0 : 650_000_000 }
}

struct LoginAttempt {
    private var current: UUID?
    mutating func begin() -> UUID { let ticket = UUID(); current = ticket; return ticket }
    mutating func cancel() { current = nil }
    func isCurrent(_ ticket: UUID) -> Bool { current == ticket }
}

enum LoginStep { case login, register, reset, verify, workspace }

enum EmailPurpose: String { case register, reset }

enum EmailCredentials {
    static func validPassword(_ value: String) -> Bool {
        (8...128).contains(value.unicodeScalars.count) && !value.allSatisfy(\.isWhitespace)
    }

    static func validCode(_ code: String) -> Bool {
        code.utf8.count == 6 && code.utf8.allSatisfy { (48...57).contains($0) }
    }
}

enum AppLoginFailure: Error { case code, credentials, email, otp, send, conflict, provider, limited, unavailable }

enum LoginFeedback {
    static func message(for error: Error) -> String {
        if let failure = error as? AppLoginFailure {
            switch failure {
            case .code: return localText("Invalid or used login code. Get a new code and try again.", "登录码无效或已用过，请重新获取")
            case .credentials: return localText("Check your workspace password, then try again.", "请检查工作区密码后重试。")
            case .email: return localText("Check your email and password or reset your password.", "请检查邮箱和密码，或重置密码。")
            case .otp: return localText("Check the code or request a new one.", "请检查验证码，或重新获取。")
            case .send: return localText("Could not send a code. Check your email address and try again.", "验证码发送失败，请检查邮箱后重试。")
            case .conflict: return localText("Check your email and try again.", "请检查邮箱后重试。")
            case .provider: return localText("Sign-in didn't finish. Try again or use email.", "登录未完成，请重试或使用邮箱登录。")
            case .limited: return localText("Too many attempts. Wait a minute and try again.", "操作过于频繁，请稍后重试。")
            case .unavailable: return localText("Unable to sign in right now. Please try again.", "暂时无法登录，请稍后重试。")
            }
        }
        let code = (error as NSError).code
        if (error as NSError).domain == NSURLErrorDomain {
            if code == NSURLErrorUserAuthenticationRequired || code == NSURLErrorUserCancelledAuthentication {
                return localText("Check your workspace password, then try again.", "请检查工作区密码后重试。")
            }
            if [NSURLErrorNotConnectedToInternet, NSURLErrorNetworkConnectionLost, NSURLErrorCannotConnectToHost,
                NSURLErrorCannotFindHost, NSURLErrorDNSLookupFailed, NSURLErrorTimedOut].contains(code) {
                return localText("Check your connection and try again.", "请检查网络连接后重试。")
            }
        }
        return localText("Unable to sign in right now. Please try again.", "暂时无法登录，请稍后重试。")
    }
}
