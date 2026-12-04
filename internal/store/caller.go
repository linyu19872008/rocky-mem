package store

import (
	"context"
	"strings"
)

// Caller identifies the client that initiated a request. It is deliberately
// transport-agnostic: MCP handlers derive it from the initialize handshake,
// REST handlers from headers, and the CLI from its process name.
//
// The audit/raw tables already have agent and session_id columns; this type is
// the missing wire between the request boundary and those columns. It is
// operational provenance, not a productivity metric: callers use it to answer
// "which agent hit this problem" and to debug scope, never to rank agents.
type Caller struct {
	Agent         string
	Surface       string
	ClientVersion string
	SessionID     string
	// Tool is the MCP tool name (mem_search, mem_get, …) when the caller is an
	// MCP client. It is empty for REST/CLI callers, which is what lets the
	// adoption metrics separate an agent's mem_get from a Web UI detail view
	// that reaches the same service method.
	Tool string
}

type callerKey struct{}

var clientAliases = map[string]string{
	"cursor":         "cursor",
	"cursor-agent":   "cursor",
	"dsh":            "dsh",
	"dsh-mcp-client": "dsh",
	"rocky-mem-dsh":  "dsh",
	"claude":         "claude-code",
	"claude-code":    "claude-code",
	"codex":          "codex",
	"openai-codex":   "codex",
	"windsurf":       "windsurf",
	"codeium":        "windsurf",
	"cline":          "cline",
	"continue":       "continue",
	"web":            "web",
	"cli":            "cli",
	"system":         "system",
	"cold-start":     "system",
	"unknown":        "unknown",
}

// NormalizeClient maps reported client names to stable, lower-case IDs. Unknown
// values intentionally collapse to "unknown": raw values still live in the
// historical agent column, but new audit rows must not invent a client.
func NormalizeClient(raw string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	if s == "" {
		return "unknown"
	}
	if canonical, ok := clientAliases[s]; ok {
		return canonical
	}
	// Preserve a safe, stable raw ID for unknown third-party clients. The UI
	// groups it as "other"; the raw value remains available for diagnostics.
	var b strings.Builder
	for _, r := range s {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '.' || r == '_' || r == '-' {
			b.WriteRune(r)
		}
	}
	if b.Len() == 0 {
		return "unknown"
	}
	out := b.String()
	if len(out) > 64 {
		out = out[:64]
	}
	return out
}

// NormalizeSurface maps transport labels to the audit surface vocabulary.
func NormalizeSurface(raw string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	switch s {
	case "stdio", "http", "web", "cli", "system":
		return s
	default:
		return "unknown"
	}
}

// WithCaller attaches caller provenance to a context. An empty agent is
// normalized to "unknown" so audit rows never claim a false identity.
func WithCaller(ctx context.Context, c Caller) context.Context {
	c.Agent = NormalizeClient(c.Agent)
	c.Surface = NormalizeSurface(c.Surface)
	c.ClientVersion = strings.TrimSpace(c.ClientVersion)
	if len(c.ClientVersion) > 64 {
		c.ClientVersion = c.ClientVersion[:64]
	}
	return context.WithValue(ctx, callerKey{}, c)
}

// CallerFrom returns the caller attached to ctx, or a safe default.
func CallerFrom(ctx context.Context) Caller {
	if ctx == nil {
		return Caller{Agent: "unknown", Surface: "unknown"}
	}
	if c, ok := ctx.Value(callerKey{}).(Caller); ok {
		c.Agent = NormalizeClient(c.Agent)
		c.Surface = NormalizeSurface(c.Surface)
		c.ClientVersion = strings.TrimSpace(c.ClientVersion)
		return c
	}
	return Caller{Agent: "unknown", Surface: "unknown"}
}
