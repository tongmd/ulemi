import Foundation
import XCTest
@testable import LiveUI

final class PhonePolicyTests: XCTestCase {
    private let app = Connection.personal(password: "example")

    func testOnlyAuthenticatedWorkspaceMainDocuments() {
        func allowed(_ frame: String = Connection.defaultAddress, host: String = "ulemi.pages.dev",
                     port: Int = 0, main: Bool = true, current: Bool = true,
                     page: String = Connection.defaultAddress) -> Bool {
            PhonePolicy.allows(connection: app, scheme: "https", host: host, port: port, main: main,
                               frame: URL(string: frame), page: URL(string: page), current: current)
        }
        XCTAssertTrue(allowed())
        XCTAssertTrue(allowed(Connection.defaultAddress + "mini/Trip-1_a.2/?pin=1#app/Trip-1_a.2", port: 443))
        XCTAssertFalse(allowed(main: false))
        XCTAssertFalse(allowed(current: false))
        XCTAssertFalse(allowed(host: "external.example"))
        XCTAssertFalse(allowed(port: 8443))
        for url in ["about:blank", "about:srcdoc", "https://ulemi.pages.dev.invalid/",
                    "https://ulemi.pages.dev/auth/link/aaa", "https://ulemi.pages.dev/mini/x/%2e%2e/",
                    "https://ulemi.pages.dev/mini/x/index.html", "https://ulemi.pages.dev/api/apps",
                    "https://ulemi.pages.dev/login", "https://ulemi.pages.dev/mini//"] {
            XCTAssertFalse(allowed(url))
            XCTAssertFalse(allowed(page: url))
        }
    }

    func testSafariAllowListNeverCarriesSessionOrArbitraryOrigins() {
        let token = String(repeating: "f", count: 64)
        XCTAssertEqual(PhonePolicy.externalLink("/auth/link/" + token)?.absoluteString, Connection.defaultAddress + "auth/link/" + token)
        XCTAssertEqual(PhonePolicy.externalLink("/mini/Trip.001/")?.absoluteString, Connection.defaultAddress + "mini/Trip.001/")
        for path in ["//external.example/", "/mini/../", "/mini/app/#fragment", "/mini/app/?token=x",
                     "/mini/app/\n", "/auth/link/" + token + "/", "/auth/link/" + token.uppercased(), "/auth/link/abc"] {
            XCTAssertNil(PhonePolicy.externalLink(path))
        }
    }

    func testDictationRequiresARecentSingleUseTap() throws {
        let now = ContinuousClock.Instant.now
        for language in ["zh-CN", "en-US"] {
            let args = ["lang":language]
            var tap: ContinuousClock.Instant? = now.advanced(by: .milliseconds(-200))
            XCTAssertEqual(try PhonePolicy.dictationLanguage(args, tap: &tap, now: now), language)
            XCTAssertNil(tap)
            XCTAssertThrowsError(try PhonePolicy.dictationLanguage(args, tap: &tap, now: now))
            for offset in [Duration.seconds(-2), .milliseconds(1)] {
                tap = now.advanced(by: offset)
                XCTAssertThrowsError(try PhonePolicy.dictationLanguage(args, tap: &tap, now: now))
                XCTAssertNil(tap)
            }
        }
    }

    func testDictationOnlyAcceptsLanguage() {
        for args in [[:], ["lang":"zh"], ["lang":"en-US "], ["lang":true], ["lang":"zh-CN","extra":"x"]] as [[String: Any]] {
            var tap: ContinuousClock.Instant? = .now
            XCTAssertThrowsError(try PhonePolicy.dictationLanguage(args, tap: &tap))
            XCTAssertNil(tap)
        }
        for error in [PhoneIssue.speechPermission, .speechUnavailable, .speechEmpty] {
            XCTAssertTrue(error.message.contains(localText("keyboard dictation", "键盘听写")))
        }
    }

    func testPayloadValidation() throws {
        XCTAssertEqual(PhonePolicy.requestID(NSNumber(value: 10)), 10)
        for id in [true, -3, 0, 0.5, "1", 9_007_199_254_740_992] as [Any] {
            XCTAssertNil(PhonePolicy.requestID(id))
        }
        XCTAssertEqual(try PhonePolicy.phone("+1 (555) 222-3333"), "+15552223333")
        XCTAssertEqual(try PhonePolicy.phone(""), "")
        XCTAssertThrowsError(try PhonePolicy.phone("123,456"))
        XCTAssertThrowsError(try PhonePolicy.text(["query": "  "], "query", max: 128))
        XCTAssertThrowsError(try PhonePolicy.text(["query": "abc\0def"], "query", max: 128))
        let window = try PhonePolicy.interval(["start": "2026-12-15T11:00:00+08:00", "end": "2026-12-15T04:00:00.000Z"])
        XCTAssertEqual(window.duration, 3_600)
        for end in ["2026-12-15T03:00:00Z", "2026-12-15T04:00:00", "2026-12-15T04:00:00Z?", "2027-01-20T04:00:00Z"] {
            XCTAssertThrowsError(try PhonePolicy.interval(["start": "2026-12-15T03:00:00Z", "end": end]))
        }
    }

    func testConcurrentRetriesAndRestarts() async throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let ledger = PhoneWrites(directory: directory)
        let writeIDs = try await withThrowingTaskGroup(of: String.self) { group in
            for _ in 0..<100 {
                group.addTask {
                    try await ledger.perform(session: "ua_1", request: "item-1", action: "calendar.add", fields: ["title"]) {
                        UUID().uuidString
                    }
                }
            }
            var results = [String]()
            for try await result in group { results.append(result) }
            return results
        }
        XCTAssertEqual(writeIDs.count, 100)
        XCTAssertEqual(Set(writeIDs).count, 1)
        let relaunched = PhoneWrites(directory: directory)
        let old = try await relaunched.perform(session: "ua_1", request: "item-1", action: "calendar.add", fields: ["title"]) {
            XCTFail("A completed request was replayed")
            return ""
        }
        XCTAssertEqual(old, writeIDs.first)
        let other = try await relaunched.perform(session: "ua_2", request: "item-1", action: "calendar.add", fields: ["title"]) { "second" }
        XCTAssertEqual(other, "second")
        do {
            _ = try await relaunched.perform(session: "ua_1", request: "item-1", action: "calendar.add", fields: ["changed"]) { "x" }
            XCTFail("Reusing a key with a changed operation must be rejected")
        } catch PhoneIssue.changed {}

        do {
            _ = try await relaunched.perform(session: "ua_1", request: "item-3", action: "calendar.add", fields: ["x"]) {
                throw PhoneIssue.permission
            }
            XCTFail()
        } catch PhoneIssue.permission {}
        let retried = try await relaunched.perform(session: "ua_1", request: "item-3", action: "calendar.add", fields: ["x"]) { "saved" }
        XCTAssertEqual(retried, "saved")
        for _ in 0..<2 {
            do {
                _ = try await relaunched.perform(session: "ua_1", request: "item-2", action: "reminder", fields: ["x"]) {
                    throw CocoaError(.fileWriteUnknown)
                }
                XCTFail("Unknown completion must not be reported as successful")
            } catch PhoneIssue.uncertain {}
        }
        do {
            _ = try await relaunched.perform(session: "ua_1", request: "item-2", action: "reminder", fields: ["x"]) {
                XCTFail("Ambiguous writes must not be retried automatically")
                return "x"
            }
            XCTFail()
        } catch PhoneIssue.uncertain {}
    }
}
