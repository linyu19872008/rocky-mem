package cli

import (
	"strings"
	"testing"
)

func TestServicePlist(t *testing.T) {
	s := &serviceSpec{
		Home: "/Users/test/Library/Application Support/rocky-mem",
		DSN:  "sqlite:///Users/test/Library/Application Support/rocky-mem/rocky-mem.db",
		Bind: "127.0.0.1:7432", Label: "com.rocky-mem.serve",
		Exe: "/usr/local/bin/rockymem",
		Log: "/Users/test/Library/Application Support/rocky-mem/serve.log",
	}
	body := servicePlist(s)
	for _, want := range []string{
		"<string>com.rocky-mem.serve</string>",
		"<string>/usr/local/bin/rockymem</string>",
		"<string>--dsn</string>",
		"<string>serve</string>",
		"<key>ROCKYMEM_HOME</key>",
		"<key>WorkingDirectory</key>",
		"<string>/Users/test/Library/Application Support/rocky-mem</string>",
		"<string>127.0.0.1:7432</string>",
	} {
		if !strings.Contains(body, want) {
			t.Fatalf("plist missing %q:\n%s", want, body)
		}
	}
}

func TestServiceUnit(t *testing.T) {
	s := &serviceSpec{
		Home: "/home/test/.local/share/rocky-mem",
		DSN:  "sqlite:///home/test/.local/share/rocky-mem/rocky-mem.db",
		Bind: "127.0.0.1:7432", Label: "rocky-mem",
		Exe: "/usr/local/bin/rockymem",
	}
	body := serviceUnit(s)
	for _, want := range []string{
		"Environment=ROCKYMEM_HOME=/home/test/.local/share/rocky-mem",
		"WorkingDirectory=/home/test/.local/share/rocky-mem",
		"ExecStart=/usr/local/bin/rockymem --dsn sqlite:///home/test/.local/share/rocky-mem/rocky-mem.db serve --bind 127.0.0.1:7432",
		"Restart=on-failure",
	} {
		if !strings.Contains(body, want) {
			t.Fatalf("unit missing %q:\n%s", want, body)
		}
	}
}
