package mcpserver

import (
	"context"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// TestToolSurface asserts the contract a client actually sees in tools/list:
// annotations for read/write gating, enums and ranges instead of bare types,
// and the required set documented in skills/rocky-mem/tools.json.
func TestToolSurface(t *testing.T) {
	ctx := context.Background()
	server := New(nil, "http")
	serverT, clientT := mcp.NewInMemoryTransports()
	go func() { _ = server.Run(ctx, serverT) }()

	client := mcp.NewClient(&mcp.Implementation{Name: "surface-test", Version: "0"}, nil)
	session, err := client.Connect(ctx, clientT, nil)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(func() { _ = session.Close() })

	list, err := session.ListTools(ctx, nil)
	if err != nil {
		t.Fatalf("list tools: %v", err)
	}
	if len(list.Tools) != 7 {
		t.Fatalf("tool count = %d, want 7", len(list.Tools))
	}
	byName := map[string]*mcp.Tool{}
	for _, tool := range list.Tools {
		byName[tool.Name] = tool
	}

	// Read tools must be auto-runnable; write tools must be non-destructive.
	for _, name := range []string{"mem_context", "mem_search", "mem_get"} {
		tool := byName[name]
		if tool == nil {
			t.Fatalf("missing %s", name)
		}
		if tool.Annotations == nil || !tool.Annotations.ReadOnlyHint {
			t.Errorf("%s: readOnlyHint not declared", name)
		}
		if tool.Annotations.OpenWorldHint == nil || *tool.Annotations.OpenWorldHint {
			t.Errorf("%s: openWorldHint should be false", name)
		}
	}
	for _, name := range []string{"mem_record", "mem_remember", "mem_rate", "mem_feedback"} {
		tool := byName[name]
		if tool == nil {
			t.Fatalf("missing %s", name)
		}
		if tool.Annotations == nil {
			t.Fatalf("%s: annotations missing", name)
		}
		if tool.Annotations.ReadOnlyHint {
			t.Errorf("%s: must not be read-only", name)
		}
		if tool.Annotations.DestructiveHint == nil || *tool.Annotations.DestructiveHint {
			t.Errorf("%s: destructiveHint should be false", name)
		}
		if tool.Annotations.OpenWorldHint == nil || *tool.Annotations.OpenWorldHint {
			t.Errorf("%s: openWorldHint should be false", name)
		}
	}
	if !byName["mem_record"].Annotations.IdempotentHint || !byName["mem_remember"].Annotations.IdempotentHint || !byName["mem_rate"].Annotations.IdempotentHint {
		t.Error("record/remember should be idempotent on content hash")
	}
	if byName["mem_feedback"].Annotations.IdempotentHint {
		t.Error("feedback must not claim idempotency: helpful increments use_count")
	}

	// mem_record: enums, required evidence, minItems, no inert team scope.
	record := props(t, byName["mem_record"])
	requireEnum(t, record, "exp_type", "howto", "pitfall", "decision", "postmortem")
	requireEnum(t, record, "outcome", "success", "failed", "unknown")
	requireNoEnumValue(t, record, "scope", "team")
	requireRequired(t, byName["mem_record"], "title", "exp_type", "evidence")
	if got := record["evidence"].(map[string]any)["minItems"]; got != float64(1) {
		t.Errorf("evidence.minItems = %v, want 1", got)
	}

	// mem_search: documented defaults and kinds enum.
	search := props(t, byName["mem_search"])
	if got := search["budget_tokens"].(map[string]any)["default"]; got != float64(1800) {
		t.Errorf("search budget default = %v, want 1800", got)
	}
	if got := search["limit"].(map[string]any)["default"]; got != float64(5) {
		t.Errorf("search limit default = %v, want 5", got)
	}
	requireNoEnumValue(t, search, "scope", "team")

	// mem_remember: stable key pattern and scope enum.
	remember := props(t, byName["mem_remember"])
	requireNoEnumValue(t, remember, "scope", "team")
	if remember["mem_key"].(map[string]any)["pattern"] == nil {
		t.Error("mem_key pattern missing")
	}

	// mem_feedback: outcome enum; mem_rate: numeric score range.
	requireEnum(t, props(t, byName["mem_feedback"]), "outcome", "helpful", "wrong", "stale")
	rate := props(t, byName["mem_rate"])
	if got := rate["score"].(map[string]any)["minimum"]; got != float64(0) {
		t.Errorf("rate score minimum = %v, want 0", got)
	}
	if got := rate["score"].(map[string]any)["maximum"]; got != float64(10) {
		t.Errorf("rate score maximum = %v, want 10", got)
	}

	// additionalProperties must be closed on every tool.
	for _, tool := range list.Tools {
		if tool.InputSchema.(map[string]any)["additionalProperties"] == nil {
			t.Errorf("%s: additionalProperties missing", tool.Name)
		}
	}
}

func props(t *testing.T, tool *mcp.Tool) map[string]any {
	t.Helper()
	root, ok := tool.InputSchema.(map[string]any)
	if !ok {
		t.Fatalf("%s: input schema is %T", tool.Name, tool.InputSchema)
	}
	p, ok := root["properties"].(map[string]any)
	if !ok {
		t.Fatalf("%s: properties missing", tool.Name)
	}
	return p
}

func requireEnum(t *testing.T, props map[string]any, field string, want ...string) {
	t.Helper()
	raw, ok := props[field].(map[string]any)["enum"].([]any)
	if !ok {
		t.Fatalf("%s: enum missing", field)
	}
	got := map[string]bool{}
	for _, v := range raw {
		got[v.(string)] = true
	}
	for _, w := range want {
		if !got[w] {
			t.Errorf("%s enum missing %q", field, w)
		}
	}
}

func requireNoEnumValue(t *testing.T, props map[string]any, field, bad string) {
	t.Helper()
	raw, ok := props[field].(map[string]any)["enum"].([]any)
	if !ok {
		t.Fatalf("%s: enum missing", field)
	}
	for _, v := range raw {
		if v.(string) == bad {
			t.Errorf("%s enum must not contain %q", field, bad)
		}
	}
}

func requireRequired(t *testing.T, tool *mcp.Tool, want ...string) {
	t.Helper()
	root := tool.InputSchema.(map[string]any)
	raw, ok := root["required"].([]any)
	if !ok {
		t.Fatalf("%s: required missing", tool.Name)
	}
	got := map[string]bool{}
	for _, v := range raw {
		got[v.(string)] = true
	}
	for _, w := range want {
		if !got[w] {
			t.Errorf("%s: required missing %q", tool.Name, w)
		}
	}
}
