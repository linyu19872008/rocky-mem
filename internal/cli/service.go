package cli

import (
	"fmt"
	"html"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/linyu19872008/rocky-mem/internal/config"
	"github.com/linyu19872008/rocky-mem/internal/daemon"
	"github.com/spf13/cobra"
)

const defaultDarwinLabel = "com.rocky-mem.serve"

type serviceSpec struct {
	Home  string
	DSN   string
	Bind  string
	Label string
	Exe   string
	Log   string
}

func defaultServiceSpec(home, dsn, bind, label string) (*serviceSpec, error) {
	if home == "" {
		h, err := config.Home()
		if err != nil {
			return nil, err
		}
		home = h
	}
	if dsn == "" {
		dsn = "sqlite://" + filepath.Join(home, "rocky-mem.db")
	}
	if bind == "" {
		bind = daemon.DefaultBind
	}
	if label == "" {
		if runtime.GOOS == "darwin" {
			label = defaultDarwinLabel
		} else {
			label = "rocky-mem"
		}
	}
	exe, err := os.Executable()
	if err != nil {
		return nil, err
	}
	return &serviceSpec{
		Home: home, DSN: dsn, Bind: bind, Label: label,
		Exe: exe, Log: filepath.Join(home, "serve.log"),
	}, nil
}

func servicePlist(s *serviceSpec) string {
	args := []string{s.Exe, "--dsn", s.DSN, "serve", "--bind", s.Bind}
	var b strings.Builder
	b.WriteString(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>` + html.EscapeString(s.Label) + `</string>
  <key>ProgramArguments</key>
  <array>
`)
	for _, a := range args {
		b.WriteString("    <string>" + html.EscapeString(a) + "</string>\n")
	}
	b.WriteString(`  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>ROCKYMEM_HOME</key>
    <string>` + html.EscapeString(s.Home) + `</string>
  </dict>
  <key>WorkingDirectory</key>
  <string>` + html.EscapeString(s.Home) + `</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>` + html.EscapeString(s.Log) + `</string>
  <key>StandardErrorPath</key>
  <string>` + html.EscapeString(s.Log) + `</string>
</dict>
</plist>
`)
	return b.String()
}

func serviceUnit(s *serviceSpec) string {
	return fmt.Sprintf(`[Unit]
Description=rocky-mem local memory daemon
After=network.target

[Service]
Type=simple
Environment=ROCKYMEM_HOME=%s
WorkingDirectory=%s
ExecStart=%s --dsn %s serve --bind %s
Restart=on-failure
RestartSec=2

[Install]
WantedBy=default.target
`, systemdEscape(s.Home), systemdEscape(s.Home), systemdEscape(s.Exe), systemdEscape(s.DSN), systemdEscape(s.Bind))
}

func systemdEscape(s string) string {
	// systemd unit values with spaces must be quoted; paths here are usually
	// space-free, but quoting is valid for both cases.
	if strings.ContainsAny(s, " \t") {
		return `"` + strings.ReplaceAll(s, `"`, `\"`) + `"`
	}
	return s
}

func servicePath(s *serviceSpec) (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	switch runtime.GOOS {
	case "darwin":
		return filepath.Join(home, "Library", "LaunchAgents", s.Label+".plist"), nil
	case "linux":
		return filepath.Join(home, ".config", "systemd", "user", "rocky-mem.service"), nil
	default:
		return "", fmt.Errorf("service install is not implemented on %s", runtime.GOOS)
	}
}

func installService(s *serviceSpec, noStart bool) error {
	if err := os.MkdirAll(s.Home, 0o700); err != nil {
		return err
	}
	path, err := servicePath(s)
	if err != nil {
		return err
	}
	body := servicePlist(s)
	if runtime.GOOS == "linux" {
		body = serviceUnit(s)
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		return err
	}
	if noStart {
		fmt.Printf("wrote %s (not started; --no-start)\n", path)
		return nil
	}
	switch runtime.GOOS {
	case "darwin":
		uid := fmt.Sprintf("%d", os.Getuid())
		_ = exec.Command("launchctl", "bootout", "gui/"+uid+"/"+s.Label).Run()
		if err := exec.Command("launchctl", "bootstrap", "gui/"+uid, path).Run(); err != nil {
			if err2 := exec.Command("launchctl", "load", "-w", path).Run(); err2 != nil {
				return fmt.Errorf("launchctl bootstrap: %v (load fallback: %v)", err, err2)
			}
		}
	case "linux":
		if err := exec.Command("systemctl", "--user", "daemon-reload").Run(); err != nil {
			return err
		}
		if err := exec.Command("systemctl", "--user", "enable", "--now", "rocky-mem.service").Run(); err != nil {
			return err
		}
	}
	fmt.Printf("installed %s\n", path)
	return nil
}

func uninstallService(s *serviceSpec) error {
	path, err := servicePath(s)
	if err != nil {
		return err
	}
	switch runtime.GOOS {
	case "darwin":
		uid := fmt.Sprintf("%d", os.Getuid())
		_ = exec.Command("launchctl", "bootout", "gui/"+uid+"/"+s.Label).Run()
	case "linux":
		_ = exec.Command("systemctl", "--user", "disable", "--now", "rocky-mem.service").Run()
	}
	if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
		return err
	}
	fmt.Printf("removed %s\n", path)
	return nil
}

func serviceStatus(s *serviceSpec) error {
	switch runtime.GOOS {
	case "darwin":
		uid := fmt.Sprintf("%d", os.Getuid())
		out, err := exec.Command("launchctl", "print", "gui/"+uid+"/"+s.Label).CombinedOutput()
		fmt.Print(string(out))
		return err
	case "linux":
		out, err := exec.Command("systemctl", "--user", "status", "rocky-mem.service", "--no-pager").CombinedOutput()
		fmt.Print(string(out))
		return err
	default:
		return fmt.Errorf("service status is not implemented on %s", runtime.GOOS)
	}
}

func cmdService() *cobra.Command {
	var home, dsn, bind, label string
	var noStart, printOnly bool
	c := &cobra.Command{
		Use:   "service",
		Short: "Install, remove, or inspect the daemon service (launchd/systemd)",
	}
	spec := func() (*serviceSpec, error) {
		return defaultServiceSpec(home, dsn, bind, label)
	}
	install := &cobra.Command{
		Use:   "install",
		Short: "Install and start the daemon as a user service",
		RunE: func(cmd *cobra.Command, args []string) error {
			s, err := spec()
			if err != nil {
				return err
			}
			if printOnly {
				if runtime.GOOS == "linux" {
					fmt.Print(serviceUnit(s))
				} else {
					fmt.Print(servicePlist(s))
				}
				return nil
			}
			return installService(s, noStart)
		},
	}
	install.Flags().StringVar(&home, "home", "", "state directory (default: platform home)")
	install.Flags().StringVar(&dsn, "dsn", "", "store DSN (default: sqlite://<home>/rocky-mem.db)")
	install.Flags().StringVar(&bind, "bind", daemon.DefaultBind, "loopback bind address")
	install.Flags().StringVar(&label, "label", "", "launchd label (default com.rocky-mem.serve)")
	install.Flags().BoolVar(&noStart, "no-start", false, "write the unit/plist but do not start it")
	install.Flags().BoolVar(&printOnly, "print", false, "print the unit/plist without writing it")

	uninstall := &cobra.Command{
		Use:   "uninstall",
		Short: "Stop and remove the user service",
		RunE: func(cmd *cobra.Command, args []string) error {
			s, err := spec()
			if err != nil {
				return err
			}
			return uninstallService(s)
		},
	}
	uninstall.Flags().StringVar(&home, "home", "", "state directory (default: platform home)")
	uninstall.Flags().StringVar(&label, "label", "", "launchd label (default com.rocky-mem.serve)")

	status := &cobra.Command{
		Use:   "status",
		Short: "Show the user service status",
		RunE: func(cmd *cobra.Command, args []string) error {
			s, err := spec()
			if err != nil {
				return err
			}
			return serviceStatus(s)
		},
	}
	status.Flags().StringVar(&home, "home", "", "state directory (default: platform home)")
	status.Flags().StringVar(&label, "label", "", "launchd label (default com.rocky-mem.serve)")

	c.AddCommand(install, uninstall, status)
	return c
}
