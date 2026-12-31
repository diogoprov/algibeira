using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace FinApp;

// FinApp.exe: liga o servidor local numa porta livre, mostra as telas numa janela e desliga ao fechar.
// Imprimir, escolher arquivo, copiar e colar já vêm prontos no WebView2.
static class Program
{
    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetForegroundWindow(nint window);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool ShowWindow(nint window, int command);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsIconic(nint window);

    [STAThread]
    static void Main()
    {
        // O Windows deixa abrir o mesmo programa duas vezes: a segunda só traz a janela que já existe.
        // O instalador usa este nome para saber que o app está aberto.
        using var single = new Mutex(true, @"Local\FinApp", out var first);
        if (!first)
        {
            foreach (var other in Process.GetProcessesByName("FinApp"))
            {
                if (other.MainWindowHandle == 0) continue;
                if (IsIconic(other.MainWindowHandle)) ShowWindow(other.MainWindowHandle, 9); // SW_RESTORE
                SetForegroundWindow(other.MainWindowHandle);
            }
            return;
        }
        ApplicationConfiguration.Initialize();
        Application.Run(new MainWindow());
    }
}

sealed partial class MainWindow : Form
{
    private readonly WebView2 web = new() { Dock = DockStyle.Fill };
    private Process? server; // a entrada padrão dele fecha junto com o app; o servidor percebe e sai
    private bool closing;
    private string unsaved = ""; // cartões com mudanças não gravadas, como a página avisou

    public MainWindow()
    {
        Text = "No Fim das Contas";
        Icon = Icon.ExtractAssociatedIcon(Environment.ProcessPath!);
        AutoScaleMode = AutoScaleMode.Dpi;
        var screen = Screen.PrimaryScreen!.WorkingArea.Size; // numa tela pequena, a janela não passa da borda
        var size = LogicalToDeviceUnits(new Size(1200, 860));
        Size = new Size(Math.Min(size.Width, screen.Width), Math.Min(size.Height, screen.Height));
        MinimumSize = LogicalToDeviceUnits(new Size(400, 500));
        StartPosition = FormStartPosition.CenterScreen;
        Controls.Add(web);
        FormClosing += (_, e) =>
        {
            // Recarregar já pergunta na própria página; fechar a janela, não.
            if (!closing && unsaved != "" && e.CloseReason == CloseReason.UserClosing)
                e.Cancel = MessageBox.Show(this, $"Em {unsaved}. Se você fechar, elas se perdem. Fechar sem gravar?", "Há mudanças não gravadas", MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) == DialogResult.No;
            if (!e.Cancel) closing = true;
        };
        FormClosed += (_, _) => server?.StandardInput.Close();
        Load += async (_, _) =>
        {
            try
            {
                await PrepareWeb();
                StartServer();
            }
            catch (WebView2RuntimeNotFoundException)
            {
                Fail("Falta o WebView2 Runtime, da Microsoft, que mostra as telas. Instale-o pelo site da Microsoft e abra o app de novo.");
            }
            catch (Exception)
            {
                Fail("Não consegui preparar a janela. Seus dados não foram apagados. Feche o app e abra de novo; se continuar, reinstale o app.");
            }
        };
    }

    private async Task PrepareWeb()
    {
        var folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "FinApp", "WebView2");
        // A cópia da memória numa falha pode ter dado financeiro: não vai para a Microsoft.
        var options = new CoreWebView2EnvironmentOptions { IsCustomCrashReportingEnabled = true };
        var environment = await CoreWebView2Environment.CreateAsync(null, folder, options);
        var controller = environment.CreateCoreWebView2ControllerOptions();
        controller.IsInPrivateModeEnabled = true; // nada de dado financeiro no cache do navegador
        await web.EnsureCoreWebView2Async(environment, controller);

        var core = web.CoreWebView2;
        core.Settings.IsReputationCheckingRequired = false; // o SmartScreen avisa a Microsoft, e a janela só abre o próprio app
        core.Settings.IsGeneralAutofillEnabled = false;
        core.Settings.IsPasswordAutosaveEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        // A janela só mostra o próprio app.
        core.NavigationStarting += (_, e) => e.Cancel = !Uri.TryCreate(e.Uri, UriKind.Absolute, out var to) || to.Host != "127.0.0.1";
        core.DocumentTitleChanged += (_, _) => { if (core.DocumentTitle != "") Text = core.DocumentTitle; }; // muda com a tela aberta
        core.WebMessageReceived += (_, e) => unsaved = e.TryGetWebMessageAsString();
        core.NewWindowRequested += (_, e) => e.Handled = true;
        core.ProcessFailed += (_, e) =>
        {
            if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) core.Reload();
            if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited)
                BeginInvoke(() => Fail("A parte que mostra as telas parou. Seus dados não foram apagados. Abra o app de novo."));
        };
    }

    private void StartServer()
    {
        var start = new ProcessStartInfo(Path.Combine(AppContext.BaseDirectory, "node.exe"))
        {
            CreateNoWindow = true,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            StandardOutputEncoding = Encoding.UTF8,
        };
        start.ArgumentList.Add(Path.Combine(AppContext.BaseDirectory, "server", "apps", "server", "dist", "main.js"));
        start.Environment["FINAPP_PORT"] = "0";
        start.Environment["FINAPP_EXIT_WITH_PARENT"] = "1";
        server = new Process { StartInfo = start, EnableRaisingEvents = true };
        // O servidor escreve o endereço quando está pronto.
        server.OutputDataReceived += (_, e) =>
        {
            var address = Address().Match(e.Data ?? "");
            if (address.Success && !closing) BeginInvoke(() => web.CoreWebView2.Navigate(address.Value));
        };
        server.Exited += (_, _) =>
        {
            if (!closing) BeginInvoke(() => Fail("O servidor local parou. Seus dados não foram apagados. Feche o app e abra de novo; se continuar, reinstale o app."));
        };
        server.Start();
        server.BeginOutputReadLine();
    }

    [GeneratedRegex(@"http://127\.0\.0\.1:\d+$")]
    private static partial Regex Address();

    private void Fail(string message)
    {
        if (closing) return;
        closing = true;
        MessageBox.Show(this, message, "O app não conseguiu continuar", MessageBoxButtons.OK, MessageBoxIcon.Error);
        Close();
    }
}
