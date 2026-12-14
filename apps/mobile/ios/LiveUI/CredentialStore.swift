import Foundation
import Security

enum CredentialStore {
    private static let service = "com.stonezhang.liveui.connection"
    private static var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
         kSecAttrAccount as String: "connection"]
    }
    static func load() -> Connection? {
        var lookup = query
        lookup[kSecReturnData as String] = true
        lookup[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        guard SecItemCopyMatching(lookup as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data else { return nil }
        return try? JSONDecoder().decode(Connection.self, from: data)
    }
    static func loadForApp() -> Connection? {
        guard let saved = load() else { return nil }
        guard saved.isAppConnection else { remove(); return nil }
        return saved
    }
    static func save(_ connection: Connection) throws {
        let data = try JSONEncoder().encode(connection)
        let status = SecItemUpdate(query as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if status == errSecItemNotFound {
            var item = query
            item[kSecValueData as String] = data
            item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
            let result = SecItemAdd(item as CFDictionary, nil)
            guard result == errSecSuccess else { throw StoreError.failed }
        } else if status != errSecSuccess { throw StoreError.failed }
    }
    static func remove() { SecItemDelete(query as CFDictionary) }
    enum StoreError: Error { case failed }
}

// Login codes and bearer credentials are exchanged natively, never in a page.
final class LoginVerifier: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    private static let http: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 30
        config.timeoutIntervalForResource = 45
        config.urlCredentialStorage = nil
        config.httpCookieStorage = nil
        config.urlCache = nil
        return URLSession(configuration: config, delegate: LoginVerifier(), delegateQueue: nil)
    }()

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }

    static func signIn(_ value: String, session: URLSession = http) async throws -> Connection {
        if let code = try Connection.loginCode(value) {
            var request = URLRequest(url: URL(string: Connection.defaultAddress + "auth/device/exchange")!)
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONEncoder().encode(["code": code])
            let (data, response) = try await session.data(for: request)
            guard let http = response as? HTTPURLResponse else { throw AppLoginFailure.unavailable }
            if [400, 401, 403, 410].contains(http.statusCode) { throw AppLoginFailure.code }
            struct Token: Decodable { let token: String }
            guard http.statusCode == 200, data.count < 4096,
                  let token = try? JSONDecoder().decode(Token.self, from: data).token,
                  token.utf8.count == 67, token.hasPrefix("ua_"),
                  token.dropFirst(3).allSatisfy({ $0.isHexDigit }) else { throw AppLoginFailure.unavailable }
            return .personal(password: token)
        }
        let candidate = Connection.personal(password: value.trimmingCharacters(in: .whitespacesAndNewlines))
        guard var request = candidate.workspaceRequest else { throw AppLoginFailure.unavailable }
        request.url?.appendPathComponent("api/apps")
        let (_, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw AppLoginFailure.unavailable }
        if http.statusCode == 401 || http.statusCode == 403 { throw AppLoginFailure.credentials }
        guard http.statusCode == 200, http.mimeType == "application/json" else { throw AppLoginFailure.unavailable }
        return candidate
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
