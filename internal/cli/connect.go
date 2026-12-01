package cli

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/linyu19872008/rocky-mem/internal/client"
	"github.com/linyu19872008/rocky-mem/internal/config"
	"github.com/linyu19872008/rocky-mem/internal/daemon"
	"github.com/linyu19872008/rocky-mem/internal/version"
	"github.com/spf13/cobra"
)

// envInfo is the machine-readable client bootstrap contract. It deliberately
// omits the bearer token unless the caller asks for it: agent host configs use
// `rockymem mcp` over stdio and need no secret in the host file.
type envInfo struct {
	Version   string `json:"version"`
	Home      string `json:"home"`
	DSN       string `json:"dsn"`
	Endpoint  string `json:"endpoint"`
	TokenFile string `json:"token_file"`
	MCPStdio  string `json:"mcp_stdio"`
	MCPHTTP   string `json:"mcp_http"`
	Reachable bool   `json:"reachable"`
	Token     string `json:"token,omitempty"`
}

func resolveEnv(showToken bool) (*envInfo, error) {
	home, err := config.Home()
	if err != nil {
		return nil, err
	}
	driver, rest, err := config.ParseDSN(flagDSN)
	if err != nil {
		return nil, err
	}
	paths, err := daemon.PathsForDriver(driver, rest)
	if err != nil {
		return nil, err
	}
	dsn := flagDSN
	if dsn == "" {
		if driver == "sqlite" {
			dsn = "sqlite://" + rest
		} else {
			dsn = rest
		}
	}
	endpoint := "http://" + daemon.DefaultBind
	tokenFile := paths.Token
	token := ""

	if r, ok := daemon.ReadRegistry(); ok {
		endpoint = strings.TrimRight(r.URL, "/")
		token = r.Token
		if d, rr, err := config.ParseDSN(r.DSN); err == nil {
			if p, err := daemon.PathsForDriver(d, rr); err == nil {
				tokenFile = p.Token
			}
		}
	} else if base, tok, ok := daemon.ResolveURLForDriver(driver, rest); ok {
		endpoint = strings.TrimRight(base, "/")
		token = tok
	}

	reachable := false
	if token != "" {
		ctx, cancel := context.WithTimeout(context.Background(), client.DialTimeout)
		reachable = client.New(endpoint, token).Health(ctx) == nil
		cancel()
	}

	out := &envInfo{
		Version:   version.Version,
		Home:      home,
		DSN:       dsn,
		Endpoint:  endpoint,
		TokenFile: tokenFile,
		MCPStdio:  "rockymem mcp",
		MCPHTTP:   endpoint + "/mcp",
		Reachable: reachable,
	}
	if showToken {
		out.Token = token
	}
	return out, nil
}

func cmdEnv() *cobra.Command {
	var asJSON, showToken bool
	c := &cobra.Command{
		Use:   "env",
		Short: "Print resolved state dir, endpoint, token file, and MCP endpoints",
		RunE: func(cmd *cobra.Command, args []string) error {
			info, err := resolveEnv(showToken)
			if err != nil {
				return err
			}
			if asJSON {
				enc := json.NewEncoder(os.Stdout)
				enc.SetIndent("", "  ")
				return enc.Encode(info)
			}
			fmt.Printf("rockymem %s\n", info.Version)
			fmt.Printf("home:        %s\n", info.Home)
			fmt.Printf("dsn:         %s\n", info.DSN)
			fmt.Printf("endpoint:    %s\n", info.Endpoint)
			fmt.Printf("token file:  %s\n", info.TokenFile)
			fmt.Printf("mcp stdio:   %s\n", info.MCPStdio)
			fmt.Printf("mcp http:    %s\n", info.MCPHTTP)
			fmt.Printf("reachable:   %v\n", info.Reachable)
			if showToken {
				fmt.Printf("token:       %s\n", info.Token)
			}
			return nil
		},
	}
	c.Flags().BoolVar(&asJSON, "json", false, "machine-readable output")
	c.Flags().BoolVar(&showToken, "show-token", false, "include the bearer token (sensitive)")
	return c
}

type hostConfig struct {
	Host     string
	Path     string
	Body     string
	Entry    map[string]any
	Writable bool
	Note     string
}

func connectConfig(host, scope, cwd, exe, home string) (*hostConfig, error) {
	if exe == "" {
		exe = executablePath()
	}
	userHome, err := os.UserHomeDir()
	if err != nil {
		return nil, err
	}
	entry := map[string]any{
		"command": exe,
		"args":    []string{"mcp"},
	}
	if home != "" {
		entry["env"] = map[string]any{"ROCKYMEM_HOME": home}
	}
	jsonBody := func(servers map[string]any) string {
		b, _ := json.MarshalIndent(map[string]any{"mcpServers": servers}, "", "  ")
		return string(b) + "\n"
	}

	switch host {
	case "cursor":
		path := filepath.Join(userHome, ".cursor", "mcp.json")
		if scope == "project" {
			path = filepath.Join(cwd, ".cursor", "mcp.json")
		}
		return &hostConfig{
			Host: "cursor", Path: path, Writable: true,
			Entry: map[string]any{"rocky-mem": entry},
			Body:  jsonBody(map[string]any{"rocky-mem": entry}),
			Note:  "Cursor merges this into mcpServers; existing servers are preserved.",
		}, nil
	case "claude-code":
		path := filepath.Join(userHome, ".claude.json")
		if scope == "project" {
			path = filepath.Join(cwd, ".mcp.json")
		}
		claudeEntry := map[string]any{
			"type": "stdio", "command": exe, "args": []string{"mcp"},
		}
		if home != "" {
			claudeEntry["env"] = map[string]any{"ROCKYMEM_HOME": home}
		}
		return &hostConfig{
			Host: "claude-code", Path: path, Writable: true,
			Entry: map[string]any{"rocky-mem": claudeEntry},
			Body:  jsonBody(map[string]any{"rocky-mem": claudeEntry}),
			Note:  "Claude Code reads mcpServers; existing servers are preserved.",
		}, nil
	case "codex":
		if scope == "project" {
			return nil, fmt.Errorf("codex project scope is not supported; use --scope user")
		}
		block := fmt.Sprintf("[mcp_servers.rocky-mem]\ncommand = %s\nargs = [\"mcp\"]\n", strconv.Quote(exe))
		if home != "" {
			block += fmt.Sprintf("env = { ROCKYMEM_HOME = %s }\n", strconv.Quote(home))
		}
		return &hostConfig{
			Host: "codex", Path: filepath.Join(userHome, ".codex", "config.toml"),
			Writable: true, Body: block,
			Note: "Codex reads [mcp_servers.*]; existing sections are preserved.",
		}, nil
	case "dsh":
		return &hostConfig{
			Host: "dsh", Writable: false,
			Body: "DSH: install the rocky-mem-dsh bundle in the web profile; it injects context at session start and registers the MCP tools.\n",
			Note: "The DSH bundle lives in the separate rocky-mem-dsh repository.",
		}, nil
	case "generic":
		return &hostConfig{
			Host: "generic", Writable: false,
			Body: jsonBody(map[string]any{"rocky-mem": entry}),
			Note: "Use `rockymem mcp` as a stdio server in any MCP client; no token is needed because the CLI discovers the daemon registry.",
		}, nil
	default:
		return nil, fmt.Errorf("unknown host %q (want cursor, claude-code, codex, dsh, generic, or all)", host)
	}
}

func executablePath() string {
	if p, err := os.Executable(); err == nil {
		return p
	}
	return "rockymem"
}

func cmdConnect() *cobra.Command {
	var hostName, scope, cwd string
	var write bool
	c := &cobra.Command{
		Use:   "connect",
		Short: "Print or write an MCP client config for one agent host",
		Long: "Print (default) or write an MCP server entry for Cursor, Claude Code, Codex, DSH, or a generic MCP client.\n\n" +
			"Writing is opt-in (--write), creates a .bak-<unix> backup, and preserves unrelated servers. " +
			"The generated entry uses `rockymem mcp` over stdio, so no bearer token is written into host config files.",
		RunE: func(cmd *cobra.Command, args []string) error {
			if hostName == "" {
				return fmt.Errorf("--host is required")
			}
			if cwd == "" {
				cwd, _ = os.Getwd()
			}
			if scope != "user" && scope != "project" {
				return fmt.Errorf("--scope must be user or project")
			}
			info, _ := resolveEnv(false)
			home := ""
			if info != nil {
				home = info.Home
			}
			if hostName == "all" {
				if write {
					return fmt.Errorf("--write needs one host; use --host cursor|claude-code|codex")
				}
				for _, h := range []string{"cursor", "claude-code", "codex", "dsh", "generic"} {
					cfg, err := connectConfig(h, scope, cwd, executablePath(), home)
					if err != nil {
						return err
					}
					fmt.Printf("## %s\n", h)
					fmt.Print(cfg.Body)
					if cfg.Note != "" {
						fmt.Printf("# %s\n\n", cfg.Note)
					}
				}
				if info != nil && !info.Reachable {
					fmt.Printf("# daemon not reachable at %s; start `rockymem serve` (and use the same ROCKYMEM_HOME if non-default).\n", info.Endpoint)
				}
				return nil
			}
			cfg, err := connectConfig(hostName, scope, cwd, executablePath(), home)
			if err != nil {
				return err
			}
			if !write {
				fmt.Print(cfg.Body)
				if cfg.Note != "" {
					fmt.Printf("# %s\n", cfg.Note)
				}
				if info != nil && !info.Reachable {
					fmt.Printf("# daemon not reachable at %s; start `rockymem serve` (and use the same ROCKYMEM_HOME if non-default).\n", info.Endpoint)
				}
				return nil
			}
			if !cfg.Writable || cfg.Path == "" {
				return fmt.Errorf("--host %s does not support --write; %s", hostName, cfg.Note)
			}
			switch hostName {
			case "cursor", "claude-code":
				if err := writeJSONEntry(cfg.Path, "rocky-mem", cfg.Entry["rocky-mem"].(map[string]any)); err != nil {
					return err
				}
			case "codex":
				if err := upsertCodexBlock(cfg.Path, cfg.Body); err != nil {
					return err
				}
			default:
				return fmt.Errorf("--host %s does not support --write", hostName)
			}
			status := "daemon unreachable; start `rockymem serve` before using this client"
			if info != nil && info.Reachable {
				status = "daemon reachable at " + info.Endpoint
			}
			fmt.Printf("wrote %s\n%s\n", cfg.Path, status)
			return nil
		},
	}
	c.Flags().StringVar(&hostName, "host", "", "cursor | claude-code | codex | dsh | generic | all")
	c.Flags().StringVar(&scope, "scope", "user", "user | project (Cursor and Claude Code)")
	c.Flags().StringVar(&cwd, "cwd", "", "project directory for --scope project (default: current directory)")
	c.Flags().BoolVar(&write, "write", false, "write the config (default: print only). Creates a .bak-<unix> backup")
	return c
}

// writeJSONEntry merges one mcpServers entry into an existing JSON config.
// The original file is copied to <path>.bak-<unix> before the atomic rewrite.
func writeJSONEntry(path, name string, entry map[string]any) error {
	root := map[string]any{}
	if b, err := os.ReadFile(path); err == nil && len(strings.TrimSpace(string(b))) > 0 {
		if err := json.Unmarshal(b, &root); err != nil {
			return fmt.Errorf("parse %s: %w", path, err)
		}
		if err := backupFile(path); err != nil {
			return err
		}
	}
	servers, _ := root["mcpServers"].(map[string]any)
	if servers == nil {
		servers = map[string]any{}
		root["mcpServers"] = servers
	}
	servers[name] = entry
	b, err := json.MarshalIndent(root, "", "  ")
	if err != nil {
		return err
	}
	return writeFileAtomic(path, append(b, '\n'), 0o600)
}

// upsertCodexBlock replaces only the [mcp_servers.rocky-mem] table, leaving
// every other section and comment in the user's config untouched.
func upsertCodexBlock(path, block string) error {
	existing := ""
	if b, err := os.ReadFile(path); err == nil {
		existing = string(b)
		if err := backupFile(path); err != nil {
			return err
		}
	}
	var kept []string
	skipping := false
	for _, line := range strings.Split(existing, "\n") {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "[mcp_servers.rocky-mem]") {
			skipping = true
			continue
		}
		if skipping && strings.HasPrefix(trimmed, "[") {
			// Drop nested tables such as [mcp_servers.rocky-mem.env] too.
			if strings.HasPrefix(trimmed, "[mcp_servers.rocky-mem]") ||
				strings.HasPrefix(trimmed, "[mcp_servers.rocky-mem.") {
				continue
			}
			skipping = false
		}
		if !skipping {
			kept = append(kept, line)
		}
	}
	out := strings.TrimRight(strings.Join(kept, "\n"), "\n")
	if out != "" {
		out += "\n\n"
	}
	out += strings.TrimSpace(block) + "\n"
	return writeFileAtomic(path, []byte(out), 0o600)
}

func backupFile(path string) error {
	b, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	return writeFileAtomic(fmt.Sprintf("%s.bak-%d", path, time.Now().Unix()), b, 0o600)
}

func writeFileAtomic(path string, body []byte, mode os.FileMode) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), ".rockymem-connect-*")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	defer os.Remove(tmpName)
	if _, err := tmp.Write(body); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Chmod(mode); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmpName, path)
}
