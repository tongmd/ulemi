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
        let logo = try XCTUnwrap(UIImage(named: "BrandMark")?.pngData()?.base64EncodedString())
        let shell = try asset("index", "html")
            .replacingOccurrences(of: "/assets/bear.png", with: "data:image/png;base64," + logo).components(separatedBy: "\n").filter {
            !$0.contains("<link ") && !$0.contains("<script ")
        }.joined(separator: "\n")
        let scripts = try ["studio", "hub", "planners", "personal", "app"].map { "<script>" + (try asset($0, "js")) + "</script>" }
        // The real client runs in an isolated web store with no server or user account.
        let services = """
        <script>
        window.EventSource = class { close() {} };
        window.fetch = async url => {
          const result = url.startsWith('/api/apps?') ? {apps:[]} :
            url === '/api/phone' ? {space:'fixture',devices:[],drafts:[]} : [];
          return new Response(JSON.stringify(result), {headers:{'Content-Type':'application/json'}});
        };
        </script>
        """
        let styles = "<style>" + (try asset("planners", "css")) + "</style>"
        return shell.replacingOccurrences(of: "</body>", with: styles + services + scripts.joined() + "</body>")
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
        var body = Data("{\"token\":\"\(token)\"}".utf8)
        var status = 200
        XCTAssertEqual(url.scheme, "https")
        XCTAssertEqual(url.host, "ulemi.pages.dev")
        var fields: [String: Any] = [:]
        if url.path != "/auth/options", url.path != "/auth/logout" {
            XCTAssertNil(secret)
            XCTAssertEqual(request.httpMethod, "POST")
            XCTAssertEqual(request.value(forHTTPHeaderField: "Content-Type"), "application/json")
            XCTAssertEqual(request.value(forHTTPHeaderField: "Origin"), "https://ulemi.pages.dev")
            var payload = request.httpBody ?? Data()
            if let stream = request.httpBodyStream {
                stream.open()
                defer { stream.close() }
                var buffer = [UInt8](repeating: 0, count: 2048)
                let n = stream.read(&buffer, maxLength: buffer.count)
                if n > 0 { payload = Data(buffer.prefix(n)) }
            }
            fields = (try? JSONSerialization.jsonObject(with: payload)) as? [String: Any] ?? [:]
        }
        switch url.path {
        case "/auth/options":
            XCTAssertEqual(request.httpMethod, "GET")
            XCTAssertNil(secret)
            body = Data(#"{"google":true,"github":false,"email":true}"#.utf8)
        case "/auth/device/exchange":
            XCTAssertEqual(fields as? [String: String], ["code":"UM-ABCDEF2345"])
        case "/auth/owner":
            XCTAssertEqual(fields["native"] as? Bool, true)
            XCTAssertEqual(fields["password"] as? String, "SampleAccess94")
        case "/auth/email/start":
            XCTAssertEqual(fields["email"] as? String, "test@example.invalid")
            XCTAssertTrue(["register","reset"].contains(fields["purpose"] as? String ?? ""))
            XCTAssertNil(fields["password"])
            body = Data()
            status = 204
        case "/auth/email/login", "/auth/email/verify":
            XCTAssertEqual(fields["native"] as? Bool, true)
            XCTAssertEqual(fields["password"] as? String, " 夹心🍪abc ")
            if url.path.hasSuffix("verify") {
                XCTAssertNil(fields["email"])
                if fields["code"] as? String == "999999" { status = 409 }
                else { XCTAssertEqual(fields["code"] as? String, "012345") }
            } else { XCTAssertEqual(fields["email"] as? String, "test@example.invalid") }
        case "/auth/mobile/exchange":
            XCTAssertEqual(fields["code"] as? String, String(repeating: "b", count: 64))
            XCTAssertTrue(MobileChallenge.isHex64(fields["verifier"] as? String ?? ""))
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
    private func localSession() -> URLSession {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [LoginFixture.self]
        return URLSession(configuration: config, delegate: LoginVerifier(), delegateQueue: nil)
    }

    func testLoginCodeAndPasswordWithLocalTransport() async throws {
        let session = localSession()
        defer { session.invalidateAndCancel() }
        XCTAssertEqual(Connection.browserLoginURL.absoluteString, "https://ulemi.pages.dev/login?device=1")
        XCTAssertThrowsError(try Connection.loginCode("UM-0123456789"))
        XCTAssertThrowsError(try Connection.loginCode("UM-ABCD"))
        let guest = try await LoginVerifier.signIn(" um-abcdef2345\n", session: session)
        XCTAssertTrue(guest.isAppConnection)
        XCTAssertEqual(guest.password.count, 67)
        try await LoginVerifier.revoke(guest, session: session)
        let owner = try await LoginVerifier.signIn("SampleAccess94", session: session)
        XCTAssertEqual(owner, guest)
    }

    func testEmailSignupLoginAndReset() async throws {
        let session = localSession()
        defer { session.invalidateAndCancel() }
        let email = "test@example.invalid", raw = " 夹心🍪abc "
        let token = try await LoginVerifier.login(email: email, password: raw, session: session)
        XCTAssertTrue(token.password.hasPrefix("ua_"))
        for purpose in [EmailPurpose.register, .reset] {
            try await LoginVerifier.sendCode(to: email, purpose: purpose, session: session)
            let verified = try await LoginVerifier.verify(code: "012345", password: raw, session: session)
            XCTAssertEqual(verified, token)
        }
        do {
            _ = try await LoginVerifier.verify(code: "999999", password: raw, session: session)
            XCTFail("Conflict response accepted")
        } catch AppLoginFailure.conflict {}
    }

    func testOAuthHandoff() async throws {
        let session = localSession()
        defer { session.invalidateAndCancel() }
        let options = try await LoginVerifier.options(session: session)
        XCTAssertTrue(options.google)
        XCTAssertFalse(options.github)
        let proof = MobileChallenge()
        XCTAssertNotEqual(proof.verifier, MobileChallenge().verifier)
        XCTAssertThrowsError(try proof.url(for: "../"))
        for provider in ["google", "github"] {
            let url = try proof.url(for: provider)
            XCTAssertEqual(url.path, "/auth/" + provider)
            XCTAssertFalse(url.absoluteString.contains(proof.verifier))
            let challenge = url.query?.dropFirst("challenge=".count) ?? ""
            XCTAssertTrue(MobileChallenge.isHex64(String(challenge)))
        }
        let code = String(repeating: "b", count: 64)
        let good = "ulemi://signin?code=\(code)"
        for bad in ["ulemi://signin?error=1", "ulemi://connect?code=\(code)", good + "&code=\(code)",
                    good + "#fragment", "ulemi://signin?code=\(code.uppercased())", String(good.dropLast())] {
            XCTAssertThrowsError(try MobileChallenge.code(from: URL(string: bad)!))
        }
        let connected = try await LoginVerifier.exchange(URL(string: good)!, challenge: proof, session: session)
        XCTAssertTrue(connected.password.hasPrefix("ua_"))
    }
}
