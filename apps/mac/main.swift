import AppKit
import WebKit

// No Fim das Contas.app: liga o servidor local numa porta livre, mostra as telas numa janela e desliga ao fechar.
final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKUIDelegate, WKNavigationDelegate, WKDownloadDelegate, WKScriptMessageHandler {
  private let server = Process()
  private let keepAlive = Pipe() // fecha junto com o app; o servidor percebe e sai
  private let output = Pipe()
  private var received = ""
  private var window: NSWindow!
  private var web: WKWebView!
  private var pageTitle: NSKeyValueObservation?
  private var unsaved = "" // cartões com mudanças não gravadas, como a página avisou

  func applicationDidFinishLaunching(_ notification: Notification) {
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent() // nada de dado financeiro no cache do WebKit
    config.userContentController.add(self, name: "print") // botão de imprimir da tela Relatório
    config.userContentController.add(self, name: "unsaved")
    web = WKWebView(frame: .zero, configuration: config)
    web.uiDelegate = self
    web.navigationDelegate = self
    web.allowsBackForwardNavigationGestures = true
    window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 1200, height: 860),
      styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
    window.title = "No Fim das Contas"
    pageTitle = web.observe(\.title) { [weak self] web, _ in
      if let title = web.title, !title.isEmpty { self?.window.title = title } // muda com a tela aberta
    }
    window.contentView = web
    window.delegate = self
    window.minSize = NSSize(width: 400, height: 500)
    window.center()
    window.setFrameAutosaveName("principal")
    window.makeKeyAndOrderFront(nil)
    NSApp.activate()
    startServer()
  }

  private func startServer() {
    server.executableURL = Bundle.main.url(forAuxiliaryExecutable: "node")
    server.arguments = [Bundle.main.resourceURL!.appendingPathComponent("server/apps/server/dist/main.js").path]
    server.environment = ProcessInfo.processInfo.environment.merging(
      ["FINAPP_PORT": "0", "FINAPP_EXIT_WITH_PARENT": "1"]) { $1 }
    server.standardInput = keepAlive
    server.standardOutput = output
    output.fileHandleForReading.readabilityHandler = { [weak self] handle in
      let text = String(decoding: handle.availableData, as: UTF8.self)
      if text.isEmpty { handle.readabilityHandler = nil }
      DispatchQueue.main.async { self?.read(text) }
    }
    server.terminationHandler = { [weak self] _ in DispatchQueue.main.async { self?.fail() } }
    do { try server.run() } catch { fail() }
  }

  // O servidor escreve o endereço quando está pronto.
  private func read(_ text: String) {
    guard web.url == nil else { return }
    received += text
    guard let line = received.range(of: #"http://127\.0\.0\.1:\d+(?=\s)"#, options: .regularExpression) else { return }
    web.load(URLRequest(url: URL(string: String(received[line]))!))
  }

  private func fail() {
    unsaved = "" // sem o servidor não dá para gravar: não adianta perguntar
    let alert = NSAlert()
    alert.messageText = "O app não conseguiu abrir"
    alert.informativeText = "O servidor local parou. Seus dados não foram apagados. Feche o app e abra de novo; se continuar, reinstale o app."
    alert.runModal()
    NSApp.terminate(nil)
  }

  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
  func applicationWillTerminate(_ notification: Notification) { server.terminationHandler = nil }
  @objc func reload() { if canLose("Recarregar") { web.reload() } }

  // Fechar, encerrar e recarregar perdem o que só está na tela: pergunta antes.
  func windowShouldClose(_ sender: NSWindow) -> Bool { canLose("Fechar") }
  func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply { canLose("Encerrar") ? .terminateNow : .terminateCancel }
  private func canLose(_ action: String) -> Bool {
    if unsaved.isEmpty { return true }
    let alert = NSAlert()
    alert.messageText = "Há mudanças não gravadas"
    alert.informativeText = "Em \(unsaved). Se você continuar, elas se perdem."
    alert.addButton(withTitle: "Voltar ao app")
    alert.addButton(withTitle: "\(action) sem gravar")
    guard alert.runModal() == .alertSecondButtonReturn else { return false }
    unsaved = "" // já respondeu: fechar a janela também encerra o app
    return true
  }
  @objc func back() { web.goBack() }
  @objc func forward() { web.goForward() }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    if message.name == "unsaved" { unsaved = message.body as? String ?? "" } else { printPage() }
  }
  @objc func printPage() {
    let info = NSPrintInfo.shared.copy() as! NSPrintInfo
    info.horizontalPagination = .fit
    info.verticalPagination = .automatic
    let operation = web.printOperation(with: info)
    operation.view?.frame = web.bounds // sem isto o WebKit imprime páginas em branco
    operation.runModal(for: window, delegate: nil, didRun: nil, contextInfo: nil)
  }

  // Botão de escolher arquivo da tela Importar.
  func webView(
    _ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo,
    completionHandler: @escaping ([URL]?) -> Void
  ) {
    let panel = NSOpenPanel()
    panel.allowsMultipleSelection = parameters.allowsMultipleSelection
    panel.beginSheetModal(for: window) { completionHandler($0 == .OK ? panel.urls : nil) }
  }

  // Arquivo que a própria tela gera, como o do calendário: pergunta onde salvar.
  func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
  func download(
    _ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void
  ) {
    let panel = NSSavePanel()
    panel.nameFieldStringValue = suggestedFilename
    panel.beginSheetModal(for: window) {
      guard $0 == .OK, let url = panel.url else { return completionHandler(nil) }
      try? FileManager.default.removeItem(at: url) // o painel já perguntou se substitui; o WebKit não grava por cima
      completionHandler(url)
    }
  }

  // A janela só mostra o próprio app.
  func webView(
    _ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    if action.shouldPerformDownload && action.request.url?.scheme == "blob" { return decisionHandler(.download) }
    decisionHandler(action.request.url?.host == "127.0.0.1" ? .allow : .cancel)
  }
}

func menu(_ title: String, _ items: [(String, Selector, String)]) -> NSMenuItem {
  let item = NSMenuItem()
  item.submenu = NSMenu(title: title)
  for (name, action, key) in items { item.submenu!.addItem(withTitle: name, action: action, keyEquivalent: key) }
  return item
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.mainMenu = NSMenu()
app.mainMenu!.items = [
  menu("No Fim das Contas", [
    ("Ocultar No Fim das Contas", #selector(NSApplication.hide(_:)), "h"),
    ("Encerrar No Fim das Contas", #selector(NSApplication.terminate(_:)), "q"),
  ]),
  menu("Editar", [
    ("Desfazer", Selector(("undo:")), "z"), ("Recortar", #selector(NSText.cut(_:)), "x"), ("Copiar", #selector(NSText.copy(_:)), "c"),
    ("Colar", #selector(NSText.paste(_:)), "v"), ("Selecionar Tudo", #selector(NSText.selectAll(_:)), "a"),
  ]),
  menu("Ir", [("Voltar", #selector(AppDelegate.back), "["), ("Avançar", #selector(AppDelegate.forward), "]")]),
  menu("Janela", [
    ("Imprimir…", #selector(AppDelegate.printPage), "p"), ("Recarregar", #selector(AppDelegate.reload), "r"), ("Minimizar", #selector(NSWindow.miniaturize(_:)), "m"),
    ("Fechar", #selector(NSWindow.performClose(_:)), "w"),
  ]),
]
app.run()
