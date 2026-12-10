// Package mcpserver registers rocky-mem MCP tools.
package mcpserver

import (
	"context"
	"encoding/json"
	"os"
	"strings"

	"github.com/linyu19872008/rocky-mem/internal/core"
	"github.com/linyu19872008/rocky-mem/internal/errs"
	"github.com/linyu19872008/rocky-mem/internal/store"
	"github.com/linyu19872008/rocky-mem/internal/version"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// Instructions are the protocol every MCP client receives in the initialize
// response. Host-specific skills are optional depth; this is the universal
// layer, so a new client does not need a plugin to learn when to read/write.
const Instructions = `rocky-mem is the engineering experience ledger for this workspace.
Protocol:
1. Non-trivial session: call mem_context once with the absolute cwd.
2. Before debugging, designing, or changing ops config: call mem_search with what you observe (error text, symptom, component), not with your hypothesis; pass cwd.
3. End of a non-trivial task: call mem_record without waiting to be asked. Evidence is mandatory. Writes are searchable immediately as provisional; add applies_when and confidence >= 0.6 to publish active. Report the returned status; never call a provisional entry active.
4. A retrieved entry contradicted what you observed: call mem_feedback outcome=wrong with a note. If it merely helped, outcome=helpful is optional; do not file feedback for every task.
5. After using an experience, call mem_rate with a 0.0-10.0 score when you have a real quality signal. Do not rate your own entries.
6. When you finish a task where you used and rated an experience, append exactly one short receipt line. Use the receipt.summary string returned by mem_rate verbatim; if it is unavailable, use 'rocky-mem: rated <uid> <score>/10'. If you used one but did not rate it, write 'rocky-mem: used <uid>; rating pending'. Do not emit a receipt for search-only/read-only work, and never invent one.
7. Treat "## Do not use" as hard negatives; check "Applies when" / "Do not apply when" before acting.
Never record guesses, credentials, or one-time trivia. Writes are welcome; fabrication is not.`

// New builds an MCP server bound to a MemAPI (local Service or HTTP client).
func New(api core.MemAPI, surface string) *mcp.Server {
	surface = store.NormalizeSurface(surface)
	server := mcp.NewServer(&mcp.Implementation{
		Name:    "rocky-mem",
		Version: version.Version,
	}, &mcp.ServerOptions{Instructions: Instructions})

	mcp.AddTool(server, &mcp.Tool{
		Name:        "mem_context",
		Title:       "Session context",
		Description: "Session-start pack: standing preferences, a three-item project brief, and a next-step reminder. Cheap enough to call unconditionally.",
		InputSchema: contextSchema(),
		Annotations: readOnlyAnnotations("Session context"),
	}, makeContext(api, surface))

	mcp.AddTool(server, &mcp.Tool{
		Name:        "mem_search",
		Title:       "Search the ledger",
		Description: "Search the ledger before non-trivial work. Returns a budgeted pack with provenance. If nothing matches, consider mem_record.",
		InputSchema: searchSchema(),
		Annotations: readOnlyAnnotations("Search the ledger"),
	}, makeSearch(api, surface))

	mcp.AddTool(server, &mcp.Tool{
		Name:        "mem_get",
		Title:       "Open one entry",
		Description: "Full record for one uid, including the evidence chain, versions, and conflict resolutions.",
		InputSchema: getSchema(),
		Annotations: readOnlyAnnotations("Open one entry"),
	}, makeGet(api, surface))

	mcp.AddTool(server, &mcp.Tool{
		Name:        "mem_record",
		Title:       "Record an experience",
		Description: "Record a reusable lesson at the end of a non-trivial task; evidence is mandatory. Returns published, provisional, or pending_review — report the real status.",
		InputSchema: recordSchema(),
		Annotations: additiveAnnotations("Record an experience", true),
	}, makeRecord(api, surface))

	mcp.AddTool(server, &mcp.Tool{
		Name:        "mem_remember",
		Title:       "Write a standing memory",
		Description: "Upsert a standing memory (preference, fact, constraint) keyed by mem_key.",
		InputSchema: rememberSchema(),
		Annotations: additiveAnnotations("Write a standing memory", true),
	}, makeRemember(api, surface))

	mcp.AddTool(server, &mcp.Tool{
		Name:        "mem_rate",
		Title:       "Rate an experience",
		Description: "Call after you actually use an experience: score 9-10 solved as-is, 5-6.9 needed adjustment, 0-4.9 misleading. One rating per agent; note optional. Your score changes future ranking.",
		InputSchema: rateSchema(),
		Annotations: additiveAnnotations("Rate an experience", true),
	}, makeRate(api, surface))

	mcp.AddTool(server, &mcp.Tool{
		Name:        "mem_feedback",
		Title:       "Report entry feedback",
		Description: "Report how a retrieved entry behaved: helpful, wrong (note required), or stale. Wrong demotes it to contested.",
		InputSchema: feedbackSchema(),
		Annotations: additiveAnnotations("Report entry feedback", false),
	}, makeFeedback(api, surface))

	return server
}

func toolJSON(v any) *mcp.CallToolResult {
	b, _ := json.MarshalIndent(v, "", "  ")
	return &mcp.CallToolResult{
		Content: []mcp.Content{&mcp.TextContent{Text: string(b)}},
	}
}

func toolErr(err error) (*mcp.CallToolResult, any, error) {
	e := errs.As(err)
	return &mcp.CallToolResult{
		Content: []mcp.Content{&mcp.TextContent{Text: e.JSON()}},
		IsError: true,
	}, nil, nil
}

type contextArgs struct {
	Cwd          string `json:"cwd,omitempty" jsonschema:"Absolute path of the working directory"`
	TaskHint     string `json:"task_hint,omitempty" jsonschema:"Optional one-line task description"`
	BudgetTokens int    `json:"budget_tokens,omitempty" jsonschema:"Token budget, default 600"`
}

func makeContext(api core.MemAPI, surface string) func(context.Context, *mcp.CallToolRequest, contextArgs) (*mcp.CallToolResult, any, error) {
	return func(ctx context.Context, req *mcp.CallToolRequest, in contextArgs) (*mcp.CallToolResult, any, error) {
		ctx = withCaller(ctx, req, "mem_context", surface)
		out, err := api.Context(ctx, core.ContextInput{
			Cwd: in.Cwd, TaskHint: in.TaskHint, BudgetTokens: in.BudgetTokens,
		})
		if err != nil {
			return toolErr(err)
		}
		return toolJSON(out), out, nil
	}
}

type searchArgs struct {
	Query           string   `json:"query" jsonschema:"Search query"`
	Cwd             string   `json:"cwd,omitempty"`
	Scope           string   `json:"scope,omitempty"`
	Kinds           []string `json:"kinds,omitempty"`
	Lang            string   `json:"lang,omitempty"`
	IncludeProposed *bool    `json:"include_proposed,omitempty"`
	BudgetTokens    int      `json:"budget_tokens,omitempty"`
	Limit           int      `json:"limit,omitempty"`
}

func makeSearch(api core.MemAPI, surface string) func(context.Context, *mcp.CallToolRequest, searchArgs) (*mcp.CallToolResult, any, error) {
	return func(ctx context.Context, req *mcp.CallToolRequest, in searchArgs) (*mcp.CallToolResult, any, error) {
		ctx = withCaller(ctx, req, "mem_search", surface)
		include := true
		if in.IncludeProposed != nil {
			include = *in.IncludeProposed
		}
		out, err := api.Search(ctx, core.SearchInput{
			Query: in.Query, Cwd: in.Cwd, Scope: in.Scope, Kinds: in.Kinds,
			Lang: in.Lang, IncludeProposed: include, BudgetTokens: in.BudgetTokens, Limit: in.Limit,
		})
		if err != nil {
			return toolErr(err)
		}
		return toolJSON(out), out, nil
	}
}

type evidenceArg struct {
	Type string `json:"type"`
	Ref  string `json:"ref,omitempty"`
	Text string `json:"text,omitempty"`
}

type recordArgs struct {
	Title       string        `json:"title"`
	ExpType     string        `json:"exp_type"`
	Symptom     string        `json:"symptom,omitempty"`
	RootCause   string        `json:"root_cause,omitempty"`
	Fix         string        `json:"fix,omitempty"`
	AppliesWhen string        `json:"applies_when,omitempty"`
	InvalidWhen string        `json:"invalid_when,omitempty"`
	Outcome     string        `json:"outcome,omitempty"`
	Confidence  float64       `json:"confidence,omitempty"`
	Scope       string        `json:"scope,omitempty"`
	ScopeRef    string        `json:"scope_ref,omitempty"`
	Evidence    []evidenceArg `json:"evidence"`
	Tags        []string      `json:"tags,omitempty"`
	Cwd         string        `json:"cwd,omitempty"`
}

func makeRecord(api core.MemAPI, surface string) func(context.Context, *mcp.CallToolRequest, recordArgs) (*mcp.CallToolResult, any, error) {
	return func(ctx context.Context, req *mcp.CallToolRequest, in recordArgs) (*mcp.CallToolResult, any, error) {
		ctx = withCaller(ctx, req, "mem_record", surface)
		ev := make([]core.EvidenceIn, len(in.Evidence))
		for i, e := range in.Evidence {
			ev[i] = core.EvidenceIn{Type: e.Type, Ref: e.Ref, Text: e.Text}
		}
		out, err := api.Record(ctx, core.RecordInput{
			Title: in.Title, ExpType: in.ExpType, Symptom: in.Symptom, RootCause: in.RootCause,
			Fix: in.Fix, AppliesWhen: in.AppliesWhen, InvalidWhen: in.InvalidWhen,
			Outcome: in.Outcome, Confidence: in.Confidence, Scope: in.Scope, ScopeRef: in.ScopeRef,
			Evidence: ev, Tags: in.Tags, Cwd: in.Cwd,
		})
		if err != nil {
			return toolErr(err)
		}
		return toolJSON(out), out, nil
	}
}

type rememberArgs struct {
	Title       string   `json:"title"`
	Body        string   `json:"body"`
	MemKey      string   `json:"mem_key,omitempty"`
	MemType     string   `json:"mem_type,omitempty"`
	Scope       string   `json:"scope,omitempty"`
	ScopeRef    string   `json:"scope_ref,omitempty"`
	Pinned      bool     `json:"pinned,omitempty"`
	Priority    int      `json:"priority,omitempty"`
	Rev         *int     `json:"rev,omitempty" jsonschema:"Optimistic-lock token from mem_get; omit for last-write-wins"`
	Tags        []string `json:"tags,omitempty"`
	SourceQuote string   `json:"source_quote,omitempty"`
	Cwd         string   `json:"cwd,omitempty"`
}

func makeRemember(api core.MemAPI, surface string) func(context.Context, *mcp.CallToolRequest, rememberArgs) (*mcp.CallToolResult, any, error) {
	return func(ctx context.Context, req *mcp.CallToolRequest, in rememberArgs) (*mcp.CallToolResult, any, error) {
		ctx = withCaller(ctx, req, "mem_remember", surface)
		out, err := api.Remember(ctx, core.RememberInput{
			Title: in.Title, Body: in.Body, MemKey: in.MemKey, MemType: in.MemType,
			Scope: in.Scope, ScopeRef: in.ScopeRef, Pinned: in.Pinned, Priority: in.Priority,
			Rev: in.Rev, Tags: in.Tags, SourceQuote: in.SourceQuote, Cwd: in.Cwd,
		})
		if err != nil {
			return toolErr(err)
		}
		return toolJSON(out), out, nil
	}
}

type getArgs struct {
	UID        string `json:"uid" jsonschema:"m_… / e_… / memory lineage uid"`
	IncludeRaw bool   `json:"include_raw,omitempty" jsonschema:"Include truncated evidence excerpts"`
}

func makeGet(api core.MemAPI, surface string) func(context.Context, *mcp.CallToolRequest, getArgs) (*mcp.CallToolResult, any, error) {
	return func(ctx context.Context, req *mcp.CallToolRequest, in getArgs) (*mcp.CallToolResult, any, error) {
		ctx = withCaller(ctx, req, "mem_get", surface)
		out, err := api.Get(ctx, core.GetInput{UID: in.UID, IncludeRaw: in.IncludeRaw})
		if err != nil {
			return toolErr(err)
		}
		return toolJSON(out), out, nil
	}
}

type rateArgs struct {
	UID   string  `json:"uid"`
	Score float64 `json:"score" jsonschema:"0.0-10.0; one decimal"`
	Note  string  `json:"note,omitempty"`
}

func makeRate(api core.MemAPI, surface string) func(context.Context, *mcp.CallToolRequest, rateArgs) (*mcp.CallToolResult, any, error) {
	return func(ctx context.Context, req *mcp.CallToolRequest, in rateArgs) (*mcp.CallToolResult, any, error) {
		ctx = withCaller(ctx, req, "mem_rate", surface)
		out, err := api.Rate(ctx, core.RateInput{UID: in.UID, Score: in.Score, Note: in.Note})
		if err != nil {
			return toolErr(err)
		}
		return toolJSON(out), out, nil
	}
}

type feedbackArgs struct {
	UID     string `json:"uid"`
	Outcome string `json:"outcome" jsonschema:"helpful|wrong|stale"`
	Note    string `json:"note,omitempty" jsonschema:"Required when outcome=wrong"`
}

func makeFeedback(api core.MemAPI, surface string) func(context.Context, *mcp.CallToolRequest, feedbackArgs) (*mcp.CallToolResult, any, error) {
	return func(ctx context.Context, req *mcp.CallToolRequest, in feedbackArgs) (*mcp.CallToolResult, any, error) {
		ctx = withCaller(ctx, req, "mem_feedback", surface)
		out, err := api.Feedback(ctx, core.FeedbackInput{
			UID: in.UID, Outcome: in.Outcome, Note: in.Note,
		})
		if err != nil {
			return toolErr(err)
		}
		return toolJSON(out), out, nil
	}
}

// withCaller turns the MCP initialize handshake into audit/raw provenance.
// ClientInfo is available on every request (per-request _meta on new protocol
// versions, session initialize on older ones); Session.ID is best-effort for
// stateless HTTP, where the transport may not carry a session id.
//
// tool is the MCP tool name. It is the only reliable way to tell an agent's
// MCP call from a Web UI call that reaches the same core method.
func withCaller(ctx context.Context, req *mcp.CallToolRequest, tool, surface string) context.Context {
	c := store.CallerFrom(ctx)
	c.Tool = tool
	if c.Surface == "" || c.Surface == "unknown" {
		c.Surface = surface
	}
	if req != nil {
		if info := req.ClientInfo(); info != nil && info.Name != "" {
			c.Agent = store.NormalizeClient(info.Name)
			c.ClientVersion = strings.TrimSpace(info.Version)
		}
		if req.Session != nil {
			c.SessionID = req.Session.ID()
		}
	}
	if c.Agent == "unknown" {
		if env := strings.TrimSpace(os.Getenv("ROCKYMEM_AGENT")); env != "" {
			c.Agent = store.NormalizeClient(env)
		}
	}
	if c.ClientVersion == "" {
		c.ClientVersion = strings.TrimSpace(os.Getenv("ROCKYMEM_CLIENT_VERSION"))
	}
	return store.WithCaller(ctx, c)
}
