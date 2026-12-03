package core_test

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/linyu19872008/rocky-mem/internal/core"
	"github.com/linyu19872008/rocky-mem/internal/store"
	"github.com/linyu19872008/rocky-mem/internal/store/sqlite"
)

func TestProjectScopePathNormalizedToProjectID(t *testing.T) {
	st, err := sqlite.Open(filepath.Join(t.TempDir(), "scope.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	ctx := store.WithCaller(context.Background(), store.Caller{Agent: "scope-test", SessionID: "s1"})
	svc := core.NewService(st)
	cwd, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}

	rec, err := svc.Record(ctx, core.RecordInput{
		Title:    "scope path normalization",
		ExpType:  "howto",
		Fix:      "pass cwd to mem_record",
		Scope:    "project",
		ScopeRef: cwd,
		Cwd:      cwd,
		Evidence: []core.EvidenceIn{{Type: "quote", Text: "observed path scope_ref"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	got, err := svc.Get(ctx, core.GetInput{UID: rec.UID})
	if err != nil {
		t.Fatal(err)
	}
	ref, _ := got.Entry["scope_ref"].(string)
	if ref == "" || ref == cwd || strings.ContainsAny(ref, "/\\") {
		t.Fatalf("scope_ref = %q, want a numeric project id, not a path", ref)
	}

	pack, err := svc.Search(ctx, core.SearchInput{Query: "scope path normalization", Cwd: cwd})
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, uid := range pack.UIDs {
		if uid == rec.UID {
			found = true
		}
	}
	if !found {
		t.Fatalf("entry not searchable under project scope: %v\n%s", pack.UIDs, pack.Pack)
	}

	ctxPack, err := svc.Context(ctx, core.ContextInput{Cwd: cwd})
	if err != nil {
		t.Fatal(err)
	}
	found = false
	for _, uid := range ctxPack.UIDs {
		if uid == rec.UID {
			found = true
		}
	}
	if !found {
		t.Fatalf("project brief did not include recent experience: %v\n%s", ctxPack.UIDs, ctxPack.Pack)
	}
	if !strings.Contains(ctxPack.Pack, "## Next") {
		t.Fatalf("project brief must tell the agent to record next: %s", ctxPack.Pack)
	}
}

func TestLongNaturalLanguageQueryDoesNotRequireEveryTerm(t *testing.T) {
	st, err := sqlite.Open(filepath.Join(t.TempDir(), "search.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	ctx := store.WithCaller(context.Background(), store.Caller{Agent: "search-test", SessionID: "s1"})
	svc := core.NewService(st)
	rec, err := svc.Record(ctx, core.RecordInput{
		Title:    "Agent MCP service strict proxy single writer",
		ExpType:  "howto",
		Fix:      "route MCP through the daemon",
		Scope:    "global",
		Evidence: []core.EvidenceIn{{Type: "quote", Text: "observed the long query fallback"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	pack, err := svc.Search(ctx, core.SearchInput{
		Query: "Agent MCP service strict proxy single writer unrelated-term",
		Limit: 5,
	})
	if err != nil {
		t.Fatal(err)
	}
	for _, uid := range pack.UIDs {
		if uid == rec.UID {
			return
		}
	}
	t.Fatalf("long query missed entry via token fallback: %v\n%s", pack.UIDs, pack.Pack)
}
