using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Windows.Forms;

namespace TheHighSeas;

public sealed class MainForm : Form
{
    private static readonly Color BgDeep = Color.FromArgb(11, 23, 41);          // ocean abyss
    private static readonly Color BgPanel = Color.FromArgb(18, 36, 60);         // dark navy
    private static readonly Color Gold = Color.FromArgb(212, 164, 78);          // pirate gold
    private static readonly Color GoldBright = Color.FromArgb(244, 210, 122);   // hover gold
    private static readonly Color TextMuted = Color.FromArgb(160, 170, 185);    // weathered parchment
    private static readonly Color BorderGold = Color.FromArgb(120, 90, 40);     // dark gold edge

    public MainForm()
    {
        Text = "The High Seas";
        Width = 560;
        Height = 460;
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = BgDeep;
        ForeColor = Gold;
        Font = new Font("Segoe UI", 10F);

        // Pull the icon embedded in our own .exe (via <ApplicationIcon> in csproj).
        // Works under single-file publish where the loose icon.ico is not next to the exe.
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); }
        catch { /* fall back to default form icon */ }

        BuildUi();
    }

    private void BuildUi()
    {
        var title = new Label
        {
            Text = "⚓  The High Seas",
            Font = new Font("Segoe UI", 26F, FontStyle.Bold),
            ForeColor = Gold,
            BackColor = Color.Transparent,
            AutoSize = false,
            TextAlign = ContentAlignment.MiddleCenter,
            Width = ClientSize.Width,
            Height = 70,
            Top = 24,
            Left = 0,
        };

        var subtitle = new Label
        {
            Text = "Choose your voyage",
            Font = new Font("Segoe UI", 10F, FontStyle.Italic),
            ForeColor = TextMuted,
            BackColor = Color.Transparent,
            AutoSize = false,
            TextAlign = ContentAlignment.MiddleCenter,
            Width = ClientSize.Width,
            Height = 24,
            Top = 92,
            Left = 0,
        };

        var serverBtn = MakeBigButton(
            primary: "Start Server + Engine Room",
            sub: "Run the backend with dashboard for admin / metrics",
            top: 140);
        serverBtn.Click += (_, _) => StartServerMode();

        var portableBtn = MakeBigButton(
            primary: "Launch SeaFlix App",
            sub: "Open the portable browser-style media player",
            top: 240);
        portableBtn.Click += (_, _) => StartPortable();

        var exitBtn = new Button
        {
            Text = "Exit",
            Font = new Font("Segoe UI", 9F),
            ForeColor = TextMuted,
            BackColor = BgDeep,
            FlatStyle = FlatStyle.Flat,
            Width = 100,
            Height = 32,
            Top = 360,
            Left = (ClientSize.Width - 100) / 2,
            Cursor = Cursors.Hand,
        };
        exitBtn.FlatAppearance.BorderColor = BorderGold;
        exitBtn.FlatAppearance.BorderSize = 1;
        exitBtn.FlatAppearance.MouseOverBackColor = BgPanel;
        exitBtn.Click += (_, _) => Close();

        Controls.Add(title);
        Controls.Add(subtitle);
        Controls.Add(serverBtn);
        Controls.Add(portableBtn);
        Controls.Add(exitBtn);
    }

    private Button MakeBigButton(string primary, string sub, int top)
    {
        var btn = new Button
        {
            Font = new Font("Segoe UI", 13F, FontStyle.Bold),
            ForeColor = Gold,
            BackColor = BgPanel,
            FlatStyle = FlatStyle.Flat,
            TextAlign = ContentAlignment.MiddleCenter,
            Width = ClientSize.Width - 80,
            Height = 80,
            Top = top,
            Left = 40,
            Cursor = Cursors.Hand,
        };
        btn.FlatAppearance.BorderColor = BorderGold;
        btn.FlatAppearance.BorderSize = 2;
        btn.FlatAppearance.MouseOverBackColor = Color.FromArgb(28, 50, 78);
        btn.FlatAppearance.MouseDownBackColor = Color.FromArgb(38, 65, 95);
        btn.MouseEnter += (_, _) => { btn.ForeColor = GoldBright; btn.FlatAppearance.BorderColor = Gold; };
        btn.MouseLeave += (_, _) => { btn.ForeColor = Gold; btn.FlatAppearance.BorderColor = BorderGold; };

        // Custom-paint a bold primary line + muted sub line. Default Button text drawing is suppressed.
        btn.Text = "";
        btn.Paint += (sender, e) =>
        {
            e.Graphics.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            e.Graphics.TextRenderingHint = System.Drawing.Text.TextRenderingHint.ClearTypeGridFit;
            var b = (Button)sender!;
            using var headFont = new Font("Segoe UI", 13F, FontStyle.Bold);
            using var subFont = new Font("Segoe UI", 9F, FontStyle.Regular);
            var headSize = TextRenderer.MeasureText(primary, headFont);
            var subSize = TextRenderer.MeasureText(sub, subFont);
            int totalH = headSize.Height + 4 + subSize.Height;
            int headY = (b.Height - totalH) / 2;
            int subY = headY + headSize.Height + 4;
            TextRenderer.DrawText(e.Graphics, primary, headFont,
                new Rectangle(0, headY, b.Width, headSize.Height), b.ForeColor,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
            TextRenderer.DrawText(e.Graphics, sub, subFont,
                new Rectangle(0, subY, b.Width, subSize.Height), TextMuted,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
        };

        return btn;
    }

    private string LocateSeaflixDir()
    {
        // Walk up from the exe looking for either a sea-flix/ folder next to
        // us (deployed layout: launcher exe sits beside sea-flix/) or the
        // repo root itself (public clone: server/ + client/ at the root and
        // the launcher built somewhere under launcher/).
        string? dir = Path.GetDirectoryName(Application.ExecutablePath) ?? Environment.CurrentDirectory;
        while (!string.IsNullOrEmpty(dir))
        {
            string sibling = Path.Combine(dir, "sea-flix");
            if (Directory.Exists(sibling)) return sibling;
            if (Directory.Exists(Path.Combine(dir, "server")) &&
                Directory.Exists(Path.Combine(dir, "client"))) return dir;
            dir = Path.GetDirectoryName(dir);
        }
        return Path.GetDirectoryName(Application.ExecutablePath) ?? Environment.CurrentDirectory;
    }

    private void StartServerMode()
    {
        string seaflixDir = LocateSeaflixDir();
        string dashboardDir = Path.Combine(seaflixDir, "dashboard");

        if (!Directory.Exists(Path.Combine(seaflixDir, "server")))
        {
            MessageBox.Show(this,
                $"Could not find the SeaFlix app folder.\nLooked from:\n{Application.ExecutablePath}",
                "The High Seas", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }

        try
        {
            // Backend server: tsx + node, leaves a console window so the user can see logs / stop with Ctrl+C.
            Process.Start(new ProcessStartInfo
            {
                FileName = "cmd.exe",
                Arguments = "/k title SeaFlix Server && node --import tsx server/src/index.ts",
                WorkingDirectory = seaflixDir,
                UseShellExecute = true,
                WindowStyle = ProcessWindowStyle.Normal,
            });

            // Give the server a moment to bind before the dashboard tries to fetch /state.
            Thread.Sleep(2000);

            if (Directory.Exists(dashboardDir))
            {
                Process.Start(new ProcessStartInfo
                {
                    FileName = "cmd.exe",
                    Arguments = "/c npx electron .",
                    WorkingDirectory = dashboardDir,
                    UseShellExecute = true,
                    WindowStyle = ProcessWindowStyle.Hidden,
                });
            }

            Close();
        }
        catch (Exception ex)
        {
            MessageBox.Show(this, "Failed to start: " + ex.Message,
                "The High Seas", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private void StartPortable()
    {
        string portable = Path.Combine(LocateSeaflixDir(), "dist-electron", "win-unpacked", "SeaFlix.exe");

        if (!File.Exists(portable))
        {
            MessageBox.Show(this,
                $"SeaFlix.exe not found.\nExpected at:\n{portable}\n\nBuild it via sea-flix/build-electron.bat first.",
                "The High Seas", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }

        try
        {
            Process.Start(new ProcessStartInfo
            {
                FileName = portable,
                UseShellExecute = true,
            });
            Close();
        }
        catch (Exception ex)
        {
            MessageBox.Show(this, "Failed to launch: " + ex.Message,
                "The High Seas", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}
