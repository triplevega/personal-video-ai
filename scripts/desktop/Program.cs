using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using (var mutex = new Mutex(true, @"Local\VStudioDesktop5173", out bool first))
        {
            if (!first) { MessageBox.Show("v studio est déjà ouvert.", "v studio"); return; }
            try { Application.Run(new StudioWindow()); }
            catch (Exception ex) { MessageBox.Show(ex.Message, "v studio · Démarrage", MessageBoxButtons.OK, MessageBoxIcon.Error); }
        }
    }
}

internal sealed class StudioWindow : Form
{
    private const string Origin = "http://127.0.0.1:5173";
    private const string RuntimePage = "https://developer.microsoft.com/microsoft-edge/webview2/";
    private readonly string root = AppDomain.CurrentDomain.BaseDirectory;
    private readonly string instance = Guid.NewGuid().ToString("N");
    private readonly HttpClient http = new HttpClient(new HttpClientHandler { UseProxy = false, AllowAutoRedirect = false }) { Timeout = TimeSpan.FromSeconds(2) };
    private readonly WebView2 web = new WebView2 { Dock = DockStyle.Fill, Visible = false, DefaultBackgroundColor = Color.FromArgb(12,21,29) };
    private readonly Label splash = new Label { Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter,
        Text = "v studio\n\nDémarrage du studio local…", Font = new Font("Segoe UI", 18), ForeColor = Color.FromArgb(163,234,214), BackColor = Color.FromArgb(12,21,29) };
    private readonly CancellationTokenSource cancellation = new CancellationTokenSource();
    private Process server;
    private StreamWriter log;
    private CoreWebView2Environment environment;
    private bool ready, closing, failed;
    private string workingData;
    private readonly object logLock = new object();

    public StudioWindow()
    {
        Text = "v studio · Atelier vidéo local";
        MinimumSize = new Size(900, 600);
        Size = new Size(1440, 900);
        StartPosition = FormStartPosition.CenterScreen;
        WindowState = FormWindowState.Maximized;
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
        Controls.Add(web); Controls.Add(splash); splash.BringToFront();
        Shown += async (s,e) => await StartAsync();
        FormClosing += CloseStudio;
        FormClosed += (s,e) => { closing = true; cancellation.Cancel(); StopServer(); http.Dispose(); cancellation.Dispose(); };
    }

    private async Task StartAsync()
    {
        try
        {
            workingData = Path.Combine(root, "data");
            Directory.CreateDirectory(workingData);
            string python = Path.Combine(root, "runtime", "python.exe");
            string script = Path.Combine(root, "scripts", "start_studio.py");
            if (!File.Exists(python) || !File.Exists(script) || !File.Exists(Path.Combine(root,"frontend","dist","transfert.html")))
                throw new InvalidOperationException("Kit incomplet. Extrais le ZIP complet dans le dossier v studio avant de lancer cette application.");
            // The profile is dedicated to v studio, never borrowed from Chrome or Edge.
            string profile = Path.Combine(workingData, "desktop-profile");
            try { environment = await CoreWebView2Environment.CreateAsync(null, profile); }
            catch (WebView2RuntimeNotFoundException)
            {
                if (MessageBox.Show("Le composant Microsoft WebView2 n’est pas installé. Ouvrir la page officielle d’installation ?", "v studio", MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes)
                    OpenExternal(RuntimePage);
                throw new InvalidOperationException("Installe WebView2 Evergreen Runtime, puis relance v studio.");
            }
            if (closing) return;
            // Do not touch or terminate unrelated processes already using the fixed origin.
            try
            {
                using (var check = new System.Net.Sockets.TcpClient())
                {
                    if (await Task.WhenAny(check.ConnectAsync("127.0.0.1",5173), Task.Delay(1500)) is Task connect && connect.IsCompleted && !connect.IsFaulted && check.Connected)
                        throw new InvalidOperationException("Le port 5173 est déjà occupé. Ferme l’ancien serveur v studio (pas seulement son onglet), puis relance. ComfyUI peut rester ouvert.");
                }
            }
            catch (System.Net.Sockets.SocketException) { }
            var logPath = Path.Combine(workingData, "desktop-startup.log");
            log = new StreamWriter(logPath, false, new System.Text.UTF8Encoding(false)) { AutoFlush = true };
            var psi = new ProcessStartInfo(python, "-X utf8 \""+script+"\" --desktop-server")
            {
                WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true,
                RedirectStandardOutput = true, RedirectStandardError = true, RedirectStandardInput = true
            };
            psi.EnvironmentVariables["PVA_DESKTOP_INSTANCE"] = instance;
            psi.EnvironmentVariables["PVA_DESKTOP_CONTROL"] = "stdin";
            server = new Process { StartInfo = psi, EnableRaisingEvents = true };
            server.OutputDataReceived += (s,e) => WriteLog(e.Data);
            server.ErrorDataReceived += (s,e) => WriteLog(e.Data);
            if (!server.Start()) throw new InvalidOperationException("Le serveur local n’a pas démarré.");
            server.BeginOutputReadLine(); server.BeginErrorReadLine();
            string build = File.ReadAllText(Path.Combine(root,"frontend","studio-build.txt")).Trim();
            var json = new JavaScriptSerializer();
            var timer = Stopwatch.StartNew();
            bool connected = false;
            while (timer.Elapsed < TimeSpan.FromSeconds(40) && !server.HasExited && !closing)
            {
                try
                {
                    using (var response = await http.GetAsync(Origin + "/api/health", cancellation.Token))
                    {
                        if (response.IsSuccessStatusCode)
                        {
                            var health = json.Deserialize<Dictionary<string,string>>(await response.Content.ReadAsStringAsync());
                            if (health.TryGetValue("desktop_instance",out string id) && id==instance &&
                                health.TryGetValue("build",out string version) && version==build &&
                                health.TryGetValue("ui",out string ui) && ui=="ready") { connected = true; break; }
                        }
                    }
                }
                catch (HttpRequestException) { }
                catch (TaskCanceledException) { }
                catch (ArgumentException) { }
                await Task.Delay(350);
            }
            if (closing) return;
            if (!connected) throw new InvalidOperationException("Le serveur local n’a pas confirmé le démarrage. Consulte data\\desktop-startup.log.");
            splash.Text = "v studio\n\nChargement de l’interface…";
            await web.EnsureCoreWebView2Async(environment);
            if (closing) return;
            Configure(web, false);
            web.CoreWebView2.NavigationCompleted += (s,e) =>
            {
                if (!ready && !closing)
                {
                    if (!e.IsSuccess) { if (e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled) Fail("Impossible de charger l’interface locale."); return; }
                    ready = true; web.Visible = true; splash.Visible = false; web.BringToFront(); web.Focus();
                }
            };
            web.Source = new Uri(Origin + "/transfert.html?welcome=1");
            server.Exited += (s,e) =>
            {
                if (!closing && !IsDisposed && IsHandleCreated)
                    try { BeginInvoke((Action)(() => { if (!closing) Fail("Le serveur v studio s’est arrêté. Consulte data\\desktop-startup.log et relance."); })); } catch (InvalidOperationException) { }
            };
        }
        catch (Exception ex) { if (!closing) Fail(ex.Message); }
    }

    private void WriteLog(string line)
    {
        if (line == null) return;
        lock (logLock) { try { log?.WriteLine(line); } catch (IOException) { } catch (ObjectDisposedException) { } }
    }
    private void Fail(string detail)
    {
        if (closing || failed) return;
        failed = true; ready = false; web.Visible = false; splash.Visible = true; splash.BringToFront();
        splash.Text = "v studio\n\n" + detail;
        StopServer();
        MessageBox.Show(detail, "v studio · Démarrage", MessageBoxButtons.OK, MessageBoxIcon.Warning);
    }
    private static bool IsLocal(string raw)
    {
        if (!Uri.TryCreate(raw, UriKind.Absolute, out Uri uri)) return false;
        return uri.Scheme=="http" && uri.Host=="127.0.0.1" && uri.Port==5173 && string.IsNullOrEmpty(uri.UserInfo);
    }
    private static bool IsLocalBlob(string raw) => raw != null && raw.StartsWith("blob:"+Origin+"/", StringComparison.Ordinal);
    private static bool IsExternal(string raw) =>
        Uri.TryCreate(raw, UriKind.Absolute, out Uri uri) && (uri.Scheme=="https" || uri.Scheme=="http") && string.IsNullOrEmpty(uri.UserInfo);
    private static void OpenExternal(string raw)
    {
        if (!IsExternal(raw)) return;
        try { Process.Start(new ProcessStartInfo(raw) { UseShellExecute = true }); }
        catch (Exception) { MessageBox.Show("Impossible d’ouvrir ce lien dans le navigateur habituel.", "v studio"); }
    }
    private void Configure(WebView2 view, bool preview)
    {
        var core = view.CoreWebView2;
        core.Settings.AreHostObjectsAllowed = false;
        core.Settings.IsWebMessageEnabled = false;
        core.Settings.AreDevToolsEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        core.NavigationStarting += (s,e) =>
        {
            if (IsLocal(e.Uri) || (preview && (IsLocalBlob(e.Uri) || e.Uri=="about:blank"))) return;
            e.Cancel = true;
            if (e.IsUserInitiated && IsExternal(e.Uri)) OpenExternal(e.Uri);
        };
        core.NewWindowRequested += async (s,e) =>
        {
            e.Handled = true;
            if (!e.IsUserInitiated) return;
            if (IsLocal(e.Uri) || IsLocalBlob(e.Uri))
            {
                var deferral = e.GetDeferral();
                Form window = null;
                try
                {
                    window = new Form { Text="v studio · Aperçu", Size=new Size(1000,760), StartPosition=FormStartPosition.CenterParent, Icon=Icon };
                    var child = new WebView2 { Dock=DockStyle.Fill };
                    window.Controls.Add(child);
                    await child.EnsureCoreWebView2Async(environment);
                    Configure(child,true);
                    e.NewWindow=child.CoreWebView2;
                    window.Show(this);
                }
                catch (Exception) { window?.Dispose(); MessageBox.Show("Impossible d’ouvrir l’aperçu.", "v studio"); }
                finally { deferral.Complete(); }
            }
            else if (IsExternal(e.Uri)) OpenExternal(e.Uri);
        };
        // The runtime's normal download UI saves ZIPs, images and videos to disk,
        // including downloads made with blob URLs. No file data is sent to the host.
        core.PermissionRequested += (s,e) =>
        {
            // Local clipboard paste works with the user's gesture. Other WebView
            // permission prompts remain under the user's control.
            if (!IsLocal(e.Uri)) e.State = CoreWebView2PermissionState.Deny;
        };
    }
    private void CloseStudio(object sender, FormClosingEventArgs e)
    {
        if (ready && e.CloseReason == CloseReason.UserClosing &&
            MessageBox.Show("Avant de quitter, vérifie que les rendus et entraînements sont terminés.\n\nQuitter v studio ? ComfyUI et Ollama restent ouverts.", "v studio", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes)
        { e.Cancel = true; return; }
        closing = true; cancellation.Cancel();
    }
    private void StopServer()
    {
        // Only terminate the exact child process that this application started.
        if (server != null)
        {
            try
            {
                if (!server.HasExited)
                {
                    try { server.StandardInput.WriteLine("quit"); server.StandardInput.Close(); } catch (IOException) { }
                    if (!server.WaitForExit(6000)) { server.Kill(); server.WaitForExit(3000); }
                }
            }
            catch (InvalidOperationException) { }
            catch (System.ComponentModel.Win32Exception) { }
            server.Dispose(); server = null;
        }
        lock (logLock) { log?.Dispose(); log=null; }
    }
}
