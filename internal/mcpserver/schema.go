package mcpserver

import (
	"encoding/json"

	"github.com/google/jsonschema-go/jsonschema"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// The tool schemas are written out explicitly instead of being inferred from
// the Go input structs. Inference can only express types and descriptions, so
// enums, ranges and defaults would disappear from tools/list — which is the
// only contract an agent actually reads. Keep these in sync with
// docs/mcp-tools.md; the two are asserted against each other there by hand.
//
// "team" is deliberately missing from every scope enum: no read path queries
// it, so a team-scoped write would be silently unretrievable. Writes reject it
// with ERR_SCOPE_FORBIDDEN instead.

const (
	scopeGlobal  = "global"
	scopeProject = "project"
	scopeSession = "session"
)

// noExtraProperties renders additionalProperties:false. The schema library
// represents a false schema as {"not":{}}; it is valid 2020-12 and validates
// identically to false.
func noExtraProperties() *jsonschema.Schema {
	return &jsonschema.Schema{Not: &jsonschema.Schema{}}
}

func object(props map[string]*jsonschema.Schema, required ...string) *jsonschema.Schema {
	return &jsonschema.Schema{
		Type:                 "object",
		Properties:           props,
		Required:             required,
		AdditionalProperties: noExtraProperties(),
	}
}

func text(desc string, minLen, maxLen int) *jsonschema.Schema {
	s := &jsonschema.Schema{Type: "string", Description: desc}
	if minLen > 0 {
		s.MinLength = intPtr(minLen)
	}
	if maxLen > 0 {
		s.MaxLength = intPtr(maxLen)
	}
	return s
}

func choice(desc string, values ...string) *jsonschema.Schema {
	enum := make([]any, len(values))
	for i, v := range values {
		enum[i] = v
	}
	return &jsonschema.Schema{Type: "string", Description: desc, Enum: enum}
}

func number(desc string, min, max float64) *jsonschema.Schema {
	return &jsonschema.Schema{Type: "number", Description: desc, Minimum: floatPtr(min), Maximum: floatPtr(max)}
}

func integer(desc string, min, max int) *jsonschema.Schema {
	return &jsonschema.Schema{Type: "integer", Description: desc, Minimum: floatPtr(float64(min)), Maximum: floatPtr(float64(max))}
}

func boolean(desc string) *jsonschema.Schema {
	return &jsonschema.Schema{Type: "boolean", Description: desc}
}

func list(desc string, items *jsonschema.Schema, minItems, maxItems int) *jsonschema.Schema {
	s := &jsonschema.Schema{Type: "array", Description: desc, Items: items}
	if minItems > 0 {
		s.MinItems = intPtr(minItems)
	}
	if maxItems > 0 {
		s.MaxItems = intPtr(maxItems)
	}
	return s
}

func withPattern(s *jsonschema.Schema, pattern string) *jsonschema.Schema {
	s.Pattern = pattern
	return s
}

func withDefault(s *jsonschema.Schema, v any) *jsonschema.Schema {
	b, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	s.Default = json.RawMessage(b)
	return s
}

func intPtr(v int) *int           { return &v }
func floatPtr(v float64) *float64 { return &v }

func contextSchema() *jsonschema.Schema {
	return object(map[string]*jsonschema.Schema{
		"cwd":           text("Absolute path of the working directory; used to infer project scope.", 0, 0),
		"task_hint":     text("Optional one-line task description, used only to prioritise pinned entries.", 0, 300),
		"budget_tokens": withDefault(integer("Token budget for the returned pack.", 200, 1200), 600),
	})
}

func searchSchema() *jsonschema.Schema {
	return object(map[string]*jsonschema.Schema{
		"query": text("What you can observe: error text, symptom, component name, or goal. Do not phrase it as your hypothesis.", 1, 500),
		"cwd":   text("Absolute path of the working directory; used to infer project scope.", 0, 0),
		"scope": choice("Scope filter. team is not supported.", scopeGlobal, scopeProject, scopeSession),
		"kinds": withDefault(list("Kinds to search: memory, experience, chunk.",
			choice("Kind.", "memory", "experience", "chunk"), 0, 3), []string{"memory", "experience", "chunk"}),
		"lang":             text("BCP-47 language filter. Omit to search all languages.", 0, 0),
		"include_proposed": withDefault(boolean("Include entries awaiting review, at reduced rank."), true),
		"budget_tokens":    withDefault(integer("Token budget for the returned pack.", 200, 4000), 1800),
		"limit":            withDefault(integer("Maximum experience entries in the pack.", 1, 50), 5),
	}, "query")
}

func getSchema() *jsonschema.Schema {
	return object(map[string]*jsonschema.Schema{
		"uid":         text("m_… (memory), e_… (experience), c_… (chunk), s_… (source), or a memory lineage uid.", 1, 0),
		"include_raw": withDefault(boolean("Include truncated excerpts of the underlying evidence."), false),
	}, "uid")
}

func evidenceItemSchema() *jsonschema.Schema {
	return object(map[string]*jsonschema.Schema{
		"type": choice("Evidence kind: quote, commit, path, url, or session.", "quote", "commit", "path", "url", "session"),
		"ref":  text("Commit sha, path, URL, or session id. Omit for type=quote.", 0, 0),
		"text": text("Verbatim excerpt. Required for type=quote.", 0, 2000),
	}, "type")
}

func recordSchema() *jsonschema.Schema {
	return object(map[string]*jsonschema.Schema{
		"title":        text("Short, searchable title of the lesson.", 1, 200),
		"exp_type":     choice("Entry kind.", "howto", "pitfall", "decision", "postmortem"),
		"symptom":      text("What is observable: the error text or wrong behaviour. Prefer verbatim output.", 0, 2000),
		"root_cause":   text("Why it happens. Prefix an unverified explanation with 'hypothesis:'.", 0, 2000),
		"fix":          text("The concrete action, including the exact command or config. Markdown.", 0, 6000),
		"applies_when": text("Conditions where this advice holds.", 0, 1000),
		"invalid_when": text("Conditions where this advice is wrong or harmful.", 0, 1000),
		"outcome":      withDefault(choice("What actually happened.", "success", "failed", "unknown"), "unknown"),
		"confidence":   number("Optional. When omitted the server derives a starting value from evidence type and outcome.", 0, 1),
		"scope":        choice("Where the entry is stored.", scopeGlobal, scopeProject, scopeSession),
		"scope_ref":    text("Explicit scope reference. Prefer cwd and let the server resolve the project.", 0, 0),
		"evidence":     list("At least one evidence item is required.", evidenceItemSchema(), 1, 10),
		"tags":         textMany("Free-form tags.", 10, 40),
		"cwd":          text("Working directory used to infer project scope when scope/scope_ref are omitted.", 0, 0),
	}, "title", "exp_type", "evidence")
}

func rememberSchema() *jsonschema.Schema {
	return object(map[string]*jsonschema.Schema{
		"title":        text("Short title of the standing preference, fact, or constraint.", 1, 200),
		"body":         text("Markdown. State the rule, not the reasoning.", 1, 4000),
		"mem_key":      withPattern(text("Optional stable key such as 'package_manager'. Providing a key enables update-in-place semantics.", 0, 80), "^[a-z0-9_.-]+$"),
		"mem_type":     withDefault(choice("Memory kind.", "pref", "fact", "constraint", "glossary"), "fact"),
		"scope":        choice("Where the memory applies.", scopeGlobal, scopeProject, scopeSession),
		"scope_ref":    text("Explicit scope reference. Prefer cwd and let the server resolve the project.", 0, 0),
		"pinned":       withDefault(boolean("Pin to the top of context packs."), false),
		"priority":     withDefault(integer("Ordering hint within the same scope.", -10, 10), 0),
		"rev":          integer("Optimistic-lock token from mem_get; omit for last-write-wins.", 1, 1<<31-1),
		"tags":         textMany("Free-form tags.", 10, 40),
		"source_quote": text("Optional origin: where this was stated.", 0, 2000),
		"cwd":          text("Working directory used to infer project scope when scope/scope_ref are omitted.", 0, 0),
	}, "title", "body")
}

func rateSchema() *jsonschema.Schema {
	return object(map[string]*jsonschema.Schema{
		"uid":   text("Experience uid: e_….", 1, 0),
		"score": number("Quality score from 0.0 to 10.0, one decimal.", 0, 10),
		"note":  text("Optional note explaining the score.", 0, 1000),
	}, "uid", "score")
}

func feedbackSchema() *jsonschema.Schema {
	return object(map[string]*jsonschema.Schema{
		"uid":     text("Entry uid: m_… (memory) or e_… (experience).", 1, 0),
		"outcome": choice("What the retrieved entry turned out to be.", "helpful", "wrong", "stale"),
		"note":    text("Required when outcome=wrong: what actually happened.", 0, 1000),
	}, "uid", "outcome")
}

// textMany is the shared shape of the tags arrays.
func textMany(desc string, maxItems, maxLen int) *jsonschema.Schema {
	return list(desc, text("", 0, maxLen), 0, maxItems)
}

// readOnlyAnnotations marks a tool that never changes knowledge. Audit rows are
// still written server-side: MCP's readOnlyHint is about the caller's
// environment, not about the server's own bookkeeping.
func readOnlyAnnotations(title string) *mcp.ToolAnnotations {
	closed := false
	return &mcp.ToolAnnotations{
		Title:         title,
		ReadOnlyHint:  true,
		OpenWorldHint: &closed,
	}
}

// additiveAnnotations marks a write that adds or supersedes rows and never
// deletes. mem_feedback is additive but not idempotent: each helpful report
// increments use_count.
func additiveAnnotations(title string, idempotent bool) *mcp.ToolAnnotations {
	closed, nonDestructive := false, false
	return &mcp.ToolAnnotations{
		Title:           title,
		DestructiveHint: &nonDestructive,
		IdempotentHint:  idempotent,
		OpenWorldHint:   &closed,
	}
}
