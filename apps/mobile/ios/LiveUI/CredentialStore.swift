import Foundation
import Security
import CryptoKit
import LocalAuthentication

enum CredentialStore {
    enum StoreError: Error { case failed }
    private static let lockFlag = "ulemi.biometricLock"
    private static func query(protected: Bool) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "com.stonezhang.liveui.connection",
         kSecAttrAccount as String: protected ? "biometric" : "connection"]
    }

    // Never trigger Face ID while deciding which screen to present on launch.
    static var protected: Bool {
        // Enrollment changes can invalidate the item. Require sign-out before a fresh account then.
        if UserDefaults.standard.bool(forKey: lockFlag) { return true }
        var item = query(protected: true)
        let context = LAContext()
        context.interactionNotAllowed = true
        item[kSecUseAuthenticationContext as String] = context
        item[kSecReturnAttributes as String] = true
        var result: CFTypeRef?
        return SecItemCopyMatching(item as CFDictionary, &result) != errSecItemNotFound
    }

    static func loadForApp(context: LAContext? = nil) -> Connection? {
        var item = query(protected: context != nil)
        if let context { item[kSecUseAuthenticationContext as String] = context }
        item[kSecReturnData as String] = true
        var result: CFTypeRef?
        guard SecItemCopyMatching(item as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data, let saved = try? JSONDecoder().decode(Connection.self, from: data),
              saved.isAppConnection else { return nil }
        return saved
    }

    static func save(_ connection: Connection, context: LAContext? = nil) throws {
        var item = query(protected: context != nil)
        let data = try JSONEncoder().encode(connection)
        if let context {
            guard let acl = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly,
                                                            .biometryCurrentSet, nil) else { throw StoreError.failed }
            item[kSecAttrAccessControl as String] = acl
            item[kSecUseAuthenticationContext as String] = context
        } else {
            let status = SecItemUpdate(item as CFDictionary, [kSecValueData as String: data] as CFDictionary)
            if status == errSecSuccess { return }
            guard status == errSecItemNotFound else { throw StoreError.failed }
            item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        }
        item[kSecValueData as String] = data
        guard SecItemAdd(item as CFDictionary, nil) == errSecSuccess else { throw StoreError.failed }
    }

    // Write first; a protected item always takes priority if the app exits mid-change.
    static func setProtection(_ enabled: Bool, for connection: Connection, context: LAContext) throws {
        if !enabled, loadForApp(context: context) != connection { throw StoreError.failed }
        try save(connection, context: enabled ? context : nil)
        guard remove(protected: !enabled) else {
            _ = remove(protected: enabled)
            throw StoreError.failed
        }
        UserDefaults.standard.set(enabled, forKey: lockFlag)
    }

    private static func remove(protected: Bool) -> Bool {
        let status = SecItemDelete(query(protected: protected) as CFDictionary)
        return status == errSecSuccess || status == errSecItemNotFound
    }
    static func remove() -> Bool {
        guard remove(protected: false), remove(protected: true) else { return false }
        UserDefaults.standard.removeObject(forKey: lockFlag)
        return true
    }
}

struct MobileChallenge {
    let verifier: String
    init() {
        verifier = (0..<32).map { _ in String(format: "%02x", UInt8.random(in: .min ... .max)) }.joined()
    }

    func url(for provider: String) throws -> URL {
        guard ["google", "github"].contains(provider) else { throw AppLoginFailure.provider }
        let digest = SHA256.hash(data: Data(verifier.utf8)).map { String(format: "%02x", $0) }.joined()
        return URL(string: Connection.defaultAddress + "auth/\(provider)?challenge=\(digest)")!
    }

    static func isHex64(_ value: String) -> Bool {
        value.utf8.count == 64 && value.utf8.allSatisfy { (48...57).contains($0) || (97...102).contains($0) }
    }

    static func code(from callback: URL) throws -> String {
        let prefix = "ulemi://signin?code="
        guard callback.absoluteString.hasPrefix(prefix) else { throw AppLoginFailure.provider }
        let code = String(callback.absoluteString.dropFirst(prefix.count))
        guard isHex64(code) else { throw AppLoginFailure.provider }
        return code
    }
}
// Login codes and bearer credentials are exchanged natively, never in a page.
final class LoginVerifier: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    private static let http = makeSession()
    static func makeSession(emailChallenge: Bool = false) -> URLSession {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 30
        config.timeoutIntervalForResource = 45
        config.urlCredentialStorage = nil
        // Email start and verify share only this sign-in attempt's ephemeral cookie jar.
        if emailChallenge { config.httpCookieAcceptPolicy = .always }
        else { config.httpCookieStorage = nil }
        config.urlCache = nil
        return URLSession(configuration: config, delegate: LoginVerifier(), delegateQueue: nil)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }

    struct Options: Decodable { let google, github: Bool }
    static func options(session: URLSession = http) async throws -> Options {
        let (data, response) = try await session.data(from: URL(string: Connection.defaultAddress + "auth/options")!)
        guard (response as? HTTPURLResponse)?.statusCode == 200, data.count < 4096 else { throw AppLoginFailure.unavailable }
        return try JSONDecoder().decode(Options.self, from: data)
    }

    private static func post(_ path: String, _ fields: [String: Any], failure: AppLoginFailure,
                             session: URLSession) async throws -> Data {
        var request = URLRequest(url: URL(string: Connection.defaultAddress + "auth/" + path)!)
        request.httpMethod = "POST"
        request.setValue(String(Connection.defaultAddress.dropLast()), forHTTPHeaderField: "Origin")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: fields)
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw AppLoginFailure.unavailable }
        if path == "email/verify", http.statusCode == 409 { throw AppLoginFailure.conflict }
        if http.statusCode == 429 { throw AppLoginFailure.limited }
        if [400, 401, 403, 410].contains(http.statusCode) { throw failure }
        guard http.statusCode == (path == "email/start" ? 204 : 200), data.count < 4096 else { throw AppLoginFailure.unavailable }
        return data
    }

    private static func connection(_ data: Data) throws -> Connection {
        struct Token: Decodable { let token: String }
        guard let token = try? JSONDecoder().decode(Token.self, from: data).token, token.hasPrefix("ua_"),
              MobileChallenge.isHex64(String(token.dropFirst(3))) else { throw AppLoginFailure.unavailable }
        return .personal(password: token)
    }

    static func sendCode(to email: String, purpose: EmailPurpose, session: URLSession) async throws {
        _ = try await post("email/start", ["email":email, "purpose":purpose.rawValue], failure: .send, session: session)
    }

    static func verify(code: String, password: String, session: URLSession) async throws -> Connection {
        try await connection(post("email/verify", ["native":true, "code":code, "password":password], failure: .otp, session: session))
    }

    static func login(email: String, password: String, session: URLSession = http) async throws -> Connection {
        try await connection(post("email/login", ["native":true, "email":email, "password":password], failure: .email, session: session))
    }

    static func exchange(_ callback: URL, challenge: MobileChallenge, session: URLSession = http) async throws -> Connection {
        let code = try MobileChallenge.code(from: callback)
        return try await connection(post("mobile/exchange", ["code":code, "verifier":challenge.verifier], failure: .provider, session: session))
    }

    static func signIn(_ value: String, session: URLSession = http) async throws -> Connection {
        if let code = try Connection.loginCode(value) {
            return try await connection(post("device/exchange", ["code":code], failure: .code, session: session))
        }
        return try await connection(post("owner", ["native":true, "password":value], failure: .credentials, session: session))
    }

    static func revoke(_ connection: Connection, session: URLSession = http) async throws {
        guard var request = connection.workspaceRequest else { throw AppLoginFailure.unavailable }
        request.url?.appendPathComponent("auth/logout")
        request.httpMethod = "POST"
        let (_, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse, [204, 401].contains(http.statusCode) else {
            throw AppLoginFailure.unavailable
        }
    }
}
