import AppKit
import WebKit

// The web view reads only the bundled artwork and UI. The host passes in the
// same JSONL events as the optional HTTP viewer, without starting a server.
@main
@MainActor
final class PocketLab: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 424, height: 478),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable],
                          backing: .buffered, defer: false)
    let view = WKWebView()
    var lastChange: Date?
    var timer: Timer?
    let log = URL(fileURLWithPath: NSString(string: ProcessInfo.processInfo.environment["POCKET_LAB_LOG"]
        ?? "~/.longevidence/pocket-lab.jsonl").expandingTildeInPath)

    static func main() {
        let app = NSApplication.shared
        let host = PocketLab()
        app.delegate = host
        app.setActivationPolicy(.regular)
        withExtendedLifetime(host) { app.run() }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let menu = NSMenu()
        let root = menu.addItem(withTitle: "Longevidence Lab", action: nil, keyEquivalent: "")
        let appMenu = NSMenu()
        root.submenu = appMenu
        appMenu.addItem(withTitle: "Quit Longevidence Lab", action: #selector(NSApp.terminate(_:)), keyEquivalent: "q")
        let edit = menu.addItem(withTitle: "Edit", action: nil, keyEquivalent: "")
        edit.submenu = NSMenu()
        edit.submenu?.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.submenu?.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.submenu?.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        let display = menu.addItem(withTitle: "View", action: nil, keyEquivalent: "")
        display.submenu = NSMenu()
        display.submenu?.addItem(withTitle: "Theme…", action: #selector(openTheme), keyEquivalent: "t").target = self
        display.submenu?.addItem(withTitle: "All Rooms", action: #selector(openMosaic), keyEquivalent: "1").target = self
        display.submenu?.addItem(withTitle: "Reopen Rooms…", action: #selector(reopenRooms), keyEquivalent: "r").target = self
        let tools = menu.addItem(withTitle: "Window", action: nil, keyEquivalent: "")
        tools.submenu = NSMenu()
        tools.submenu?.addItem(withTitle: "Connect to Computer…", action: #selector(connect), keyEquivalent: "k").target = self
        tools.submenu?.addItem(withTitle: "Keep on Top", action: #selector(togglePin), keyEquivalent: "p").target = self
        tools.submenu?.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        tools.submenu?.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        NSApp.mainMenu = menu

        window.title = "Longevidence Lab"
        window.backgroundColor = NSColor(red: 1, green: 0.988, blue: 0.94, alpha: 1)
        window.contentMinSize = NSSize(width: 320, height: 230)
        window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        window.isReleasedWhenClosed = false
        view.configuration.userContentController.add(self, name: "lab")
        setPin(UserDefaults.standard.object(forKey: "Pinned") as? Bool ?? true)
        window.contentView = view
        if let frame = NSScreen.main?.visibleFrame {
            window.setFrameTopLeftPoint(NSPoint(x: frame.maxX - window.frame.width - 18, y: frame.maxY - 18))
        }
        window.setFrameAutosaveName("PocketLabWindow")
        view.navigationDelegate = self
        view.uiDelegate = self
        if let icon = NSImage(contentsOf: rootURL.appendingPathComponent("flask.svg")) {
            NSApp.applicationIconImage = icon
        }
        if let port = UserDefaults.standard.string(forKey: "DockerPort").flatMap(Int.init),
           (1...65535).contains(port) {
            remote = "127.0.0.1:\(port)"
            UserDefaults.standard.set(remote, forKey: "Computer")
        }
        loadSource()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    // Keep using the bundled app on remote connections. Only the JSON crosses
    // the network. A source change reloads the view to drop the previous log.
    var remote = UserDefaults.standard.string(forKey: "Computer") ?? ""
    var polling: Task<Void, Never>?
    let session = URLSession(configuration: .ephemeral)
    let rootURL = Bundle.main.resourceURL!.appendingPathComponent("lab", isDirectory: true)

    static func endpoint(_ input: String) -> URL? {
        let address = input.contains("://") ? input : "http://" + input
        guard var url = URLComponents(string: address), url.scheme == "http",
              let host = url.host, !host.isEmpty, url.user == nil, url.password == nil,
              host.range(of: #"^[a-zA-Z0-9][a-zA-Z0-9.-]*$"#, options: .regularExpression) != nil,
              (1...65535).contains(url.port ?? 8766) else { return nil }
        url.port = url.port ?? 8766
        guard url.path.isEmpty || url.path == "/" ||
                url.path.range(of: #"^/view/[0-9a-f]{32}/?$"#, options: .regularExpression) != nil else { return nil }
        url.path = (url.path.hasSuffix("/") ? url.path : url.path + "/") + "feed"
        url.query = nil
        url.fragment = nil
        return url.url
    }

    @objc func openTheme() {
        view.evaluateJavaScript("showMenu()")
    }

    @objc func openMosaic() {
        view.evaluateJavaScript("document.querySelector('dialog').close(); showRooms()")
    }

    @objc func reopenRooms() {
        view.evaluateJavaScript("showClosedRooms()")
    }

    @objc func connect() {
        view.evaluateJavaScript("showComputer()")
    }

    // Only the bundled top-level viewer may change the window or source.
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame,
              message.frameInfo.request.url?.standardizedFileURL == rootURL.appendingPathComponent("index.html").standardizedFileURL,
              let data = message.body as? [String: String] else { return }
        switch data["action"] {
        case "quota":
            let path = data["path"] ?? "quota"
            guard ["quota", "workers", "contributions"].contains(path), let id = data["id"], let body = data["body"],
                  body.utf8.count <= 512, path != "contributions" || body.isEmpty,
                  let feed = Self.endpoint(remote), feed.path == "/feed", !remote.isEmpty else { return }
            Task { await quota(feed, path: path, id: id, body: body) }
        case "pin": togglePin()
        case "computer":
            guard let input = data["host"] else { return }
            if input.isEmpty {
                remote = ""
            } else {
                guard let url = Self.endpoint(input), let host = url.host, let port = url.port else {
                    view.evaluateJavaScript("document.getElementById('hostError').textContent = 'Enter a host name or IP with an optional port.'")
                    return
                }
                remote = port == 8766 ? host : "\(host):\(port)"
                if url.path != "/feed" { remote += String(url.path.dropLast(4)) }
            }
            UserDefaults.standard.set(remote, forKey: "Computer")
            loadSource()
        default: break
        }
    }

    func loadSource() {
        timer?.invalidate()
        polling?.cancel()
        let displayHost = String(remote.prefix(while: { $0 != "/" }))
        window.title = remote.isEmpty ? "Longevidence Lab" : "Longevidence Lab · " + displayHost
        let controller = view.configuration.userContentController
        controller.removeAllUserScripts()
        // The name is validated by endpoint() and serialized for the JS context.
        let name = String(decoding: try! JSONEncoder().encode(displayHost), as: UTF8.self)
        controller.addUserScript(WKUserScript(
            source: "window.pocketDesktop = true; window.pocketPinned = \(window.level == .floating); window.pocketRemote = " + name,
            injectionTime: .atDocumentStart, forMainFrameOnly: true))
        view.loadFileURL(rootURL.appendingPathComponent("index.html"), allowingReadAccessTo: rootURL)
    }

    // Restrict settings, worker switches and contributions to the current feed origin. Private LAN links are view-only.
    func quota(_ feed: URL, path: String, id: String, body: String) async {
        let url = feed.deletingLastPathComponent().appendingPathComponent(path)
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 6)
        if !body.isEmpty {
            request.httpMethod = "POST"
            request.httpBody = Data(body.utf8)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.setValue("1", forHTTPHeaderField: "X-Lab-Settings")
            request.setValue(String(feed.absoluteString.dropLast(5)), forHTTPHeaderField: "Origin")
        }
        var status = 0
        var response = ""
        if let (bytes, result) = try? await session.data(for: request),
           let http = result as? HTTPURLResponse, http.url == url, bytes.count <= 4_194_304 {
            status = http.statusCode
            response = String(decoding: bytes, as: UTF8.self)
        }
        guard Self.endpoint(remote) == feed else { return }
        _ = try? await view.callAsyncJavaScript("window.labQuotaReply?.(id, status, body)",
              arguments: ["id": id, "status": status, "body": response], in: nil, contentWorld: .page)
    }

    func follow(_ url: URL) async {
        var tag: String?
        var connected = false
        while !Task.isCancelled {
            var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 6)
            request.setValue(tag, forHTTPHeaderField: "If-None-Match")
            do {
                let (data, reply) = try await session.data(for: request)
                try Task.checkCancellation()
                guard let http = reply as? HTTPURLResponse, http.url == url,
                      http.statusCode == 200 || (http.statusCode == 304 && tag != nil)
                else { throw URLError(.badServerResponse) }
                if http.statusCode == 200 {
                    let json = String(decoding: data, as: UTF8.self)
                    _ = try await view.callAsyncJavaScript("window.receiveFeed(JSON.parse(text))",
                        arguments: ["text": json], in: nil, contentWorld: .page)
                    tag = http.value(forHTTPHeaderField: "ETag")
                }
                if !connected && !Task.isCancelled {
                    _ = try await view.evaluateJavaScript("window.connectionStatus('')")
                    connected = true
                }
            } catch {
                if Task.isCancelled { return }
                connected = false
                _ = try? await view.evaluateJavaScript("window.connectionStatus('Reconnecting to ' + window.pocketRemote + '…')")
            }
            try? await Task.sleep(nanoseconds: 2_500_000_000)
        }
    }

    func setPin(_ enabled: Bool) {
        window.level = enabled ? .floating : .normal
        if view.url != nil { view.evaluateJavaScript("updatePin(\(enabled))") }
    }

    @objc func togglePin() {
        setPin(window.level != .floating)
        UserDefaults.standard.set(window.level == .floating, forKey: "Pinned")
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        timer?.invalidate()
        polling?.cancel()
        if !remote.isEmpty, let url = Self.endpoint(remote) {
            polling = Task { await self.follow(url) }
            return
        }
        roomVersions.removeAll()
        nextCheck = .distantPast
        lastChange = nil
        update()
        checkRooms()
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated {
                self?.update()
                self?.checkRooms()
            }
        }
        timer?.tolerance = 0.2
    }

    // The five independent jobs have a heartbeat and a progress log per room.
    // Read these two files only. No supervisor commands are needed.
    let run: URL = {
        if let location = ProcessInfo.processInfo.environment["POCKET_LAB_RUN"] {
            return URL(fileURLWithPath: NSString(string: location).expandingTildeInPath)
        }
        let base = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".local/state/longevidence")
        let children = (try? FileManager.default.contentsOfDirectory(atPath: base.path)) ?? []
        let latest = children.filter { $0.range(of: #"^recognition-[0-9]{8}$"#, options: .regularExpression) != nil }.max()
        return base.appendingPathComponent(latest ?? "rooms")
    }()
    var nextCheck = Date.distantPast
    var roomVersions = [String: String]()

    func checkRooms() {
        guard Date() >= nextCheck else { return }
        nextCheck = Date().addingTimeInterval(4)
        var changes = [String: [String: String]]()
        for key in ["itp", "regen", "time", "synergy", "pqasd"] {
            let folder = run.appendingPathComponent(key)
            let file = folder.appendingPathComponent("events.log")
            guard let statusData = try? Data(contentsOf: folder.appendingPathComponent("status.json")),
                  let status = try? JSONSerialization.jsonObject(with: statusData) as? [String: Any],
                  var phase = status["phase"] as? String,
                  let stamp = status["heartbeat"] as? String,
                  let heartbeat = ISO8601DateFormatter().date(from: stamp),
                  let modified = try? file.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
            else { continue }
            if ["running", "finishing", "retrying", "between turns"].contains(phase)
                && heartbeat.timeIntervalSinceNow < -30 { phase = "offline" }
            let version = phase + String(modified.timeIntervalSince1970)
            guard roomVersions[key] != version,
                  let lines = try? String(contentsOf: file, encoding: .utf8) else { continue }
            roomVersions[key] = version
            changes[key] = ["phase": phase, "log": lines]
        }
        if !changes.isEmpty {
            view.callAsyncJavaScript("window.loadRooms(changes)", arguments: ["changes": changes],
                                     in: nil, in: .page, completionHandler: nil)
        }
    }

    func update() {
        guard let changed = try? log.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate,
              changed != lastChange, let data = try? String(contentsOf: log, encoding: .utf8),
              !data.isEmpty, data.hasSuffix("\n") else { return }
        lastChange = changed
        view.callAsyncJavaScript("window.loadSession(text)", arguments: ["text": data],
                                 in: nil, in: .page) { result in
            if case .failure(let error) = result { NSLog("Longevidence Lab: %@", error.localizedDescription) }
        }
    }

    // Challenge links belong in the default browser. Keep the local view local.
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { return decisionHandler(.cancel) }
        if url.isFileURL { return decisionHandler(.allow) }
        if url.scheme == "https", url.host == "longevidence.org" { NSWorkspace.shared.open(url) }
        decisionHandler(.cancel)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}
