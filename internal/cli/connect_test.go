package cli

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestConnectConfigs(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	cwd := t.TempDir()
	exe := "/opt/rocky-mem/bin/rockymem"

	cursor, err := connectConfig("cursor", "user", cwd, exe, home)
	if err != nil {
		t.Fatal(err)
	}
	if cursor.Path != filepath.Join(home, ".cursor", "mcp.json") || !cursor.Writable {
		t.Fatalf("cursor config = %+v", cursor)
	}
	if !strings.Contains(cursor.Body, `"command": "/opt/rocky-mem/bin/rockymem"`) || !strings.Contains(cursor.Body, `"mcp"`) || !strings.Contains(cursor.Body, `ROCKYMEM_HOME`) {
		t.Fatalf("cursor body = %s", cursor.Body)
	}

	cursorProject, err := connectConfig("cursor", "project", cwd, exe, home)
	if err != nil {
		t.Fatal(err)
	}
	if cursorProject.Path != filepath.Join(cwd, ".cursor", "mcp.json") {
		t.Fatalf("cursor project path = %s", cursorProject.Path)
	}

	claude, err := connectConfig("claude-code", "user", cwd, exe, home)
	if err != nil {
		t.Fatal(err)
	}
	if claude.Path != filepath.Join(home, ".claude.json") || !strings.Contains(claude.Body, `"type": "stdio"`) {
		t.Fatalf("claude config = %+v", claude)
	}

	codex, err := connectConfig("codex", "user", cwd, exe, home)
	if err != nil {
		t.Fatal(err)
	}
	if codex.Path != filepath.Join(home, ".codex", "config.toml") || !strings.Contains(codex.Body, "[mcp_servers.rocky-mem]") || !strings.Contains(codex.Body, "ROCKYMEM_HOME") {
		t.Fatalf("codex config = %+v", codex)
	}

	dsh, err := connectConfig("dsh", "user", cwd, exe, home)
	if err != nil {
		t.Fatal(err)
	}
	if dsh.Writable || !strings.Contains(dsh.Body, "rocky-mem-dsh") {
		t.Fatalf("dsh config = %+v", dsh)
	}

	generic, err := connectConfig("generic", "user", cwd, exe, home)
	if err != nil {
		t.Fatal(err)
	}
	if generic.Writable || !strings.Contains(generic.Body, "mcpServers") {
		t.Fatalf("generic config = %+v", generic)
	}
}

func TestWriteJSONEntryPreservesServers(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "mcp.json")
	if err := os.WriteFile(path, []byte(`{"mcpServers":{"other":{"command":"x"}},"theme":"dark"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	entry := map[string]any{"command": "/bin/rockymem", "args": []string{"mcp"}}
	if err := writeJSONEntry(path, "rocky-mem", entry); err != nil {
		t.Fatal(err)
	}
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var root map[string]any
	if err := json.Unmarshal(b, &root); err != nil {
		t.Fatal(err)
	}
	servers, _ := root["mcpServers"].(map[string]any)
	if _, ok := servers["other"]; !ok {
		t.Fatalf("existing server removed: %s", b)
	}
	if _, ok := servers["rocky-mem"]; !ok {
		t.Fatalf("rocky-mem server missing: %s", b)
	}
	if root["theme"] != "dark" {
		t.Fatalf("unrelated top-level key changed: %s", b)
	}
	backups, err := filepath.Glob(path + ".bak-*")
	if err != nil || len(backups) != 1 {
		t.Fatalf("backup = %v, %v", backups, err)
	}
}

func TestUpsertCodexBlockPreservesOtherTables(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "config.toml")
	if err := os.WriteFile(path, []byte("[mcp_servers.other]\ncommand = \"x\"\n\n[shell]\nfoo = \"bar\"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	block := "[mcp_servers.rocky-mem]\ncommand = \"/bin/rockymem\"\nargs = [\"mcp\"]\n"
	if err := upsertCodexBlock(path, block); err != nil {
		t.Fatal(err)
	}
	if err := upsertCodexBlock(path, block); err != nil {
		t.Fatal(err)
	}
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	text := string(b)
	for _, want := range []string{"[mcp_servers.other]", "[shell]", "[mcp_servers.rocky-mem]"} {
		if !strings.Contains(text, want) {
			t.Fatalf("missing %s in:\n%s", want, text)
		}
	}
	if strings.Count(text, "[mcp_servers.rocky-mem]") != 1 {
		t.Fatalf("duplicate rocky-mem block:\n%s", text)
	}
}
