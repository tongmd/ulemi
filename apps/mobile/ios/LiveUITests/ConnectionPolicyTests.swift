import XCTest
import WebKit
@testable import LiveUI

final class ConnectionPolicyTests: XCTestCase {
    private let connection = Connection(address: "https://liveui.example/liveui/", username: "user", password: "secret", realm: "Ulemi")
    func testRejectsCleartextAndURLCredentials() {
        for address in ["http://liveui.example/liveui/", "https://" + "user:secret" + "@liveui.example/", "https://liveui.example/?token=secret", "https://liveui.example/#secret", "file:///tmp/index.html"] {
            XCTAssertNil(Connection.validURL(address))
        }
        XCTAssertNotNil(Connection.validURL("https://liveui.example:8443/liveui/"))
    }
    func testExactOrigin() {
        XCTAssertTrue(connection.contains(URL(string: "https://LIVEUI.example:443/api")!))
        for address in ["http://liveui.example/", "https://liveui.example:8443/", "https://liveui.example.attacker.test/", "https://attacker.test/", "https://" + "injected:credential" + "@liveui.example/"] {
            XCTAssertFalse(connection.contains(URL(string: address)!))
        }
    }
    func testExactAuthenticationScopeAndSingleAttempt() {
        func accepts(_ host: String = "liveui.example", _ port: Int = 443, _ scheme: String = "https", _ realm: String = "Ulemi", _ method: String = NSURLAuthenticationMethodHTTPBasic, _ failures: Int = 0) -> Bool {
            connection.accepts(host: host, port: port, protocolName: scheme, realm: realm, method: method, failures: failures)
        }
        XCTAssertTrue(accepts())
        XCTAssertFalse(accepts("attacker.test"))
        XCTAssertFalse(accepts("liveui.example", 8443))
        XCTAssertFalse(accepts("liveui.example", 443, "http"))
        XCTAssertFalse(accepts("liveui.example", 443, "https", "other"))
        XCTAssertFalse(accepts("liveui.example", 443, "https", "Ulemi", NSURLAuthenticationMethodServerTrust))
        XCTAssertFalse(accepts("liveui.example", 443, "https", "Ulemi", NSURLAuthenticationMethodHTTPBasic, 1))
    }
}

final class OnboardingPolicyTests: XCTestCase {
    func testFirstLoginReturnAndExplicitReplay() {
        XCTAssertFalse(OnboardingPolicy.shouldPresent(signedIn: false, completed: false))
        XCTAssertTrue(OnboardingPolicy.shouldPresent(signedIn: true, completed: false))
        XCTAssertFalse(OnboardingPolicy.shouldPresent(signedIn: true, completed: true))
        XCTAssertFalse(OnboardingPolicy.shouldPresent(signedIn: false, completed: true))
        // Logging out does not reset the guide preference. Replay is an explicit
        // account-menu presentation and never writes this preference to false.
        let defaults = UserDefaults(suiteName: UUID().uuidString)!
        defaults.set(true, forKey: "liveui.onboarding.completed.v1")
        XCTAssertFalse(OnboardingPolicy.shouldPresent(signedIn: true, completed: defaults.bool(forKey: "liveui.onboarding.completed.v1")))
    }
    func testReduceMotionHasNoLaunchDelay() {
        XCTAssertEqual(OnboardingPolicy.launchDelay(reduceMotion: true), 0)
        XCTAssertLessThanOrEqual(OnboardingPolicy.launchDelay(reduceMotion: false), 700_000_000)
    }
    func testCancelledOrSupersededLoginCannotAcceptLateSuccess() {
        var attempt = LoginAttempt()
        let old = attempt.begin()
        attempt.cancel()
        XCTAssertFalse(attempt.isCurrent(old))
        let next = attempt.begin()
        XCTAssertFalse(attempt.isCurrent(old))
        XCTAssertTrue(attempt.isCurrent(next))
        attempt.cancel()
        XCTAssertFalse(attempt.isCurrent(next))
    }
    func testPrivateWorkspaceOnly() {
        let connection = Connection.personal(password: "fixture")
        XCTAssertTrue(connection.isAppConnection)
        XCTAssertEqual(connection.url?.absoluteString, "https://ulemi.pages.dev/")
        XCTAssertTrue(connection.accepts(host: "ulemi.pages.dev", port: 443, protocolName: "https",
                                         realm: "Ulemi", method: NSURLAuthenticationMethodHTTPBasic, failures: 0))
        XCTAssertFalse(connection.contains(URL(string: "https://app.ulemi.stonezhang.com/")!))
        XCTAssertFalse(Connection(address: Connection.defaultAddress, username: "other", password: "fixture", realm: "Ulemi").isAppConnection)
    }
    func testLanguageUsesPhoneRegionOrTimeZone() {
        for tag in ["yue", "zh-Hant", "en-HK", "en-CN"] {
            XCTAssertEqual(RegionalLanguage.resolve(preferred: tag, region: "US", zone: "UTC"), .zh)
        }
        for zone in ["Asia/Shanghai", "Asia/Urumqi", "Asia/Hong_Kong", "Asia/Taipei"] {
            XCTAssertEqual(RegionalLanguage.resolve(preferred: "en-US", region: "US", zone: zone), .zh)
        }
        XCTAssertEqual(RegionalLanguage.resolve(preferred: "en-US", region: "MO", zone: "UTC"), .zh)
        XCTAssertEqual(RegionalLanguage.resolve(preferred: "ja-JP", region: "JP", zone: "Asia/Tokyo"), .en)
    }
    func testFriendlyErrorsDistinguishCredentialsFromNetwork() {
        XCTAssertTrue(LoginFeedback.message(for: AppLoginFailure.credentials).contains(localText("workspace password", "工作区密码")))
        let offline = LoginFeedback.message(for: URLError(.notConnectedToInternet))
        XCTAssertTrue(offline.contains(localText("connection", "网络")))
        XCTAssertEqual(LoginFeedback.message(for: URLError(.timedOut)), offline)
        XCTAssertFalse(LoginFeedback.message(for: NSError(domain: "private-backend-url", code: 503)).contains("private-backend-url"))
    }
}

@MainActor
final class WorkspacePresentationTests: XCTestCase {
    private func loadShell() throws -> String {
        func asset(_ name: String, _ type: String) throws -> String {
            let path = try XCTUnwrap(Bundle(for: WorkspacePresentationTests.self).url(forResource: name, withExtension: type))
            return try String(contentsOf: path, encoding: .utf8)
        }
        let shell = try asset("index", "html").components(separatedBy: "\n").filter {
            !$0.contains("<link ") && !$0.contains("<script ")
        }.joined(separator: "\n")
        let scripts = try ["studio", "hub", "app"].map { "<script>" + (try asset($0, "js")) + "</script>" }
        // The real client runs in an isolated web store with no server or user account.
        let services = """
        <script>
        window.EventSource = class { close() {} };
        window.fetch = async url => {
          const result = url.startsWith('/api/apps?') ? {apps:[]} : [];
          return new Response(JSON.stringify(result), {headers:{'Content-Type':'application/json'}});
        };
        </script>
        """
        return shell.replacingOccurrences(of: "</body>", with: services + scripts.joined() + "</body>")
    }

    private func evaluate(_ expression: String, in page: WKWebView) async throws -> Any {
        try await withCheckedThrowingContinuation { continuation in
            page.evaluateJavaScript(expression) { result, error in
                if let error { continuation.resume(throwing: error) }
                else { continuation.resume(returning: result ?? NSNull()) }
            }
        }
    }

    func testWorkspaceBootsWithDeviceLanguageAndUsesRealBackAction() async throws {
        let shell = try loadShell()
        for language in [RegionalLanguage.zh, .en] {
            let connection = Connection(address: "https://fixture.invalid/", username: "fixture", password: "fixture", realm: "Ulemi")
            let model = BrowserModel()
            model.connection = connection
            let config = BrowserView.configuration(language: language)
            config.websiteDataStore = .nonPersistent()
            XCTAssertTrue(config.allowsInlineMediaPlayback)
            XCTAssertTrue(config.mediaTypesRequiringUserActionForPlayback.isEmpty)
            let page = WKWebView(frame: CGRect(x: 0, y: 0, width: 390, height: 700), configuration: config)
            let coordinator = BrowserView.Coordinator(connection: connection, model: model)
            model.webView = page; coordinator.activeWebView = page; page.navigationDelegate = coordinator
            defer { page.stopLoading(); page.navigationDelegate = nil }
            page.loadHTMLString(shell, baseURL: connection.url)
            for _ in 0..<450 {
                if model.workspaceReady || model.workspaceError != nil { break }
                try await Task.sleep(nanoseconds: 100_000_000)
            }
            XCTAssertNil(model.workspaceError)
            XCTAssertTrue(model.workspaceReady)
            let result = try await evaluate("""
            (() => {
              document.querySelector('#menu').click();
              return [document.documentElement.lang, navigator.userAgent.includes('\(language.userAgent)') ? 'native' : 'missing',
                      document.querySelector('#menu-panel').hidden ? 'hidden' : 'open'];
            })()
            """, in: page)
            XCTAssertEqual(result as? [String], [language == .zh ? "zh-CN" : "en", "native", "open"])
            model.goBack()
            let hidden = try await evaluate("document.querySelector('#menu-panel').hidden", in: page)
            XCTAssertEqual(hidden as? Bool, true)
        }
    }
}

private final class LoginFixture: URLProtocol {
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}
    override func startLoading() {
        let url = request.url!
        let secret = request.value(forHTTPHeaderField: "Authorization")
        let token = "ua_" + String(repeating: "a", count: 64)
        let body: Data
        let status: Int
        XCTAssertEqual(url.scheme, "https")
        XCTAssertEqual(url.host, "ulemi.pages.dev")
        switch url.path {
        case "/auth/device/exchange":
            XCTAssertEqual(request.httpMethod, "POST")
            XCTAssertNil(secret)
            XCTAssertEqual(request.value(forHTTPHeaderField: "Content-Type"), "application/json")
            var payload = request.httpBody ?? Data()
            if let stream = request.httpBodyStream {
                stream.open()
                defer { stream.close() }
                var buffer = [UInt8](repeating: 0, count: 128)
                let n = stream.read(&buffer, maxLength: buffer.count)
                if n > 0 { payload = Data(buffer.prefix(n)) }
            }
            let fields = try? JSONDecoder().decode([String: String].self, from: payload)
            XCTAssertEqual(fields, ["code":"UM-ABCDEF2345"])
            body = Data("{\"token\":\"\(token)\"}".utf8)
            status = 200
        case "/api/apps":
            XCTAssertEqual(request.httpMethod, "GET")
            XCTAssertEqual(secret, "Basic " + Data("stone:SampleAccess94".utf8).base64EncodedString())
            body = Data("{\"apps\":[]}".utf8)
            status = 200
        case "/auth/logout":
            XCTAssertEqual(request.httpMethod, "POST")
            XCTAssertEqual(secret, "Basic " + Data("stone:\(token)".utf8).base64EncodedString())
            body = Data()
            status = 204
        default:
            XCTFail("Unexpected account endpoint")
            body = Data()
            status = 404
        }
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: url, statusCode: status, httpVersion: nil, headerFields: ["Content-Type":"application/json"])!, cacheStoragePolicy: .notAllowed)
        if !body.isEmpty { client?.urlProtocol(self, didLoad: body) }
        client?.urlProtocolDidFinishLoading(self)
    }
}

final class DeviceLoginTests: XCTestCase {
    func testLoginCodeAndPasswordWithLocalTransport() async throws {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [LoginFixture.self]
        let session = URLSession(configuration: config)
        defer { session.invalidateAndCancel() }
        XCTAssertEqual(Connection.browserLoginURL.absoluteString, "https://ulemi.pages.dev/login?device=1")
        XCTAssertThrowsError(try Connection.loginCode("UM-0123456789"))
        XCTAssertThrowsError(try Connection.loginCode("UM-ABCD"))
        let guest = try await LoginVerifier.signIn(" um-abcdef2345\n", session: session)
        XCTAssertTrue(guest.isAppConnection)
        XCTAssertEqual(guest.password.count, 67)
        try await LoginVerifier.revoke(guest, session: session)
        let owner = try await LoginVerifier.signIn("SampleAccess94", session: session)
        XCTAssertEqual(owner.password, "SampleAccess94")
    }
}
