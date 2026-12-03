package store

import "context"

// Caller identifies the client that initiated a request. It is deliberately
// transport-agnostic: MCP handlers derive it from the initialize handshake,
// REST handlers from headers, and the CLI from its process name.
//
// The audit/raw tables already have agent and session_id columns; this type is
// the missing wire between the request boundary and those columns. It is
// operational provenance, not a productivity metric: callers use it to answer
// "which agent hit this problem" and to debug scope, never to rank agents.
type Caller struct {
	Agent     string
	SessionID string
	// Tool is the MCP tool name (mem_search, mem_get, …) when the caller is an
	// MCP client. It is empty for REST/CLI callers, which is what lets the
	// adoption metrics separate an agent's mem_get from a Web UI detail view
	// that reaches the same service method.
	Tool string
}

type callerKey struct{}

// WithCaller attaches caller provenance to a context. An empty agent is
// normalised to "unknown" so audit rows never claim a false identity.
func WithCaller(ctx context.Context, c Caller) context.Context {
	if c.Agent == "" {
		c.Agent = "unknown"
	}
	return context.WithValue(ctx, callerKey{}, c)
}

// CallerFrom returns the caller attached to ctx, or a safe default.
func CallerFrom(ctx context.Context) Caller {
	if ctx == nil {
		return Caller{Agent: "unknown"}
	}
	if c, ok := ctx.Value(callerKey{}).(Caller); ok {
		if c.Agent == "" {
			c.Agent = "unknown"
		}
		return c
	}
	return Caller{Agent: "unknown"}
}
