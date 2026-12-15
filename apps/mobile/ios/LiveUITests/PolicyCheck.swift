// Standalone Foundation check: see README. This does not exercise WKWebView or UIKit.
import Foundation
@main
struct PolicyCheck {
    static func main() {
        let c = Connection(address: "https://liveui.example/liveui/", username: "user", password: "secret", realm: "Ulemi")
        for bad in ["http://liveui.example/", "https://" + "u:p" + "@liveui.example/", "https://liveui.example/?key=secret", "https://liveui.example/#x", "file:///tmp/a", "https://liveui.example:0/"] {
            precondition(Connection.validURL(bad) == nil)
        }
        precondition(c.contains(URL(string: "https://LIVEUI.example:443/api")!))
        for bad in ["http://liveui.example/", "https://liveui.example:444/", "https://liveui.example.attacker.test/", "https://" + "injected:credential" + "@liveui.example/"] {
            precondition(!c.contains(URL(string: bad)!))
        }
        func accepts(host: String = "liveui.example", port: Int = 443, scheme: String = "https", realm: String = "Ulemi", method: String = NSURLAuthenticationMethodHTTPBasic, failures: Int = 0) -> Bool {
            c.accepts(host: host, port: port, protocolName: scheme, realm: realm, method: method, failures: failures)
        }
        precondition(accepts())
        precondition(!accepts(host: "elsewhere.test"))
        precondition(!accepts(port: 444))
        precondition(!accepts(scheme: "http"))
        precondition(!accepts(realm: "other"))
        precondition(!accepts(method: NSURLAuthenticationMethodServerTrust))
        precondition(!accepts(failures: 1))
        precondition(OnboardingPolicy.launchDelay(reduceMotion: true) == 0)
        precondition(OnboardingPolicy.launchDelay(reduceMotion: false) <= 700_000_000)
        var attempts = LoginAttempt()
        let old = attempts.begin()
        attempts.cancel()
        precondition(!attempts.isCurrent(old))
        let current = attempts.begin()
        precondition(!attempts.isCurrent(old) && attempts.isCurrent(current))
        precondition(!c.isAppConnection)
        let privateSite = Connection.personal(password: "p")
        precondition(privateSite.isAppConnection && privateSite.url?.host == "ulemi.pages.dev")
        precondition(privateSite.accepts(host:"ulemi.pages.dev", port:443, protocolName:"https", realm:"Ulemi", method:NSURLAuthenticationMethodHTTPBasic, failures:0))
        precondition(!privateSite.contains(URL(string:"https://app.ulemi.stonezhang.com/")!))
        for (tag, region, zone, expected) in [
            ("en-US", "US", "Asia/Shanghai", RegionalLanguage.zh),
            ("fr", "TW", "Europe/Paris", .zh),
            ("zh-Hans", "US", "America/New_York", .zh),
            ("en-HK", "US", "UTC", .zh),
            ("yue", "CA", "America/Toronto", .zh),
            ("ko-KR", "KR", "Asia/Seoul", .en)
        ] { precondition(RegionalLanguage.resolve(preferred: tag, region: region, zone: zone) == expected) }
        precondition(LoginFeedback.message(for: AppLoginFailure.credentials).contains(localText("workspace password","工作区密码")))
        precondition(LoginFeedback.message(for: URLError(.notConnectedToInternet)).contains(localText("connection","网络")))
        precondition(!LoginFeedback.message(for: NSError(domain: "secret-url", code: 500)).contains("secret-url"))
        precondition(EmailCredentials.validPassword(" 夹心🍪abc "))
        precondition(EmailCredentials.validPassword(String(repeating: "字", count: 128)))
        precondition(EmailCredentials.validPassword(String(repeating: "e\u{301}", count: 4)))
        for invalid in ["1234567", "        ", String(repeating: "🍪", count: 129)] {
            precondition(!EmailCredentials.validPassword(invalid))
        }
        precondition(EmailCredentials.validCode("012345"))
        for invalid in ["12345","1234567","１２３４５６","12a456"] { precondition(!EmailCredentials.validCode(invalid)) }
        let loginCode = try? Connection.loginCode("  um-abcdef2345\n")
        precondition(loginCode == "UM-ABCDEF2345")
        precondition((try? Connection.loginCode("UM-0123456789")) == nil)
        precondition(Connection.browserLoginURL.absoluteString == "https://ulemi.pages.dev/login?device=1")
        precondition(c.workspaceRequest == nil)
        precondition(privateSite.workspaceRequest?.url == privateSite.url)
        print("Connection, language, authentication and first-use policy checks passed")
    }
}
