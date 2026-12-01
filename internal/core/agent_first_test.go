package core_test

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/linyu19872008/rocky-mem/internal/core"
	"github.com/linyu19872008/rocky-mem/internal/store"
	"github.com/linyu19872008/rocky-mem/internal/store/sqlite"
)

// TestProvisionalWriteIsImmediatelyUsable is the agent-first contract:
// evidence-backed writes are indexed in the same transaction, searchable
// without human approval, and promoted by corroborating feedback instead of a
// review queue.
func TestProvisionalWriteIsImmediatelyUsable(t *testing.T) {
	dir := t.TempDir()
	st, err := sqlite.Open(filepath.Join(dir, "rocky-mem.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	ctxA := store.WithCaller(context.Background(), store.Caller{Agent: "pytest-a", SessionID: "session-1"})
	ctxB := store.WithCaller(context.Background(), store.Caller{Agent: "pytest-b", SessionID: "session-1"})
	if _, err := st.EnsureLocalUser(ctxA); err != nil {
		t.Fatal(err)
	}
	svc := &core.Service{Store: st}

	rec, err := svc.Record(ctxA, core.RecordInput{
		Title:   "provisional lesson",
		ExpType: "pitfall",
		Fix:     "apply the small fix",
		Outcome: "success",
		Scope:   "global",
		Evidence: []core.EvidenceIn{{
			Type: "quote",
			Text: "observed the failure and the fix",
		}},
	})
	if err != nil {
		t.Fatal(err)
	}
	if rec.Status != "provisional" || rec.Trust != "proposed" {
		t.Fatalf("want provisional/proposed, got %s/%s", rec.Status, rec.Trust)
	}
	if !rec.Searchable || rec.ReviewRequired {
		t.Fatalf("provisional must be searchable without review: %+v", rec)
	}
	if rec.Promotion == "" {
		t.Fatal("provisional response must explain how to promote")
	}

	pack, err := svc.Search(ctxA, core.SearchInput{Query: "provisional lesson", IncludeProposed: true})
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, uid := range pack.UIDs {
		if uid == rec.UID {
			found = true
			break
		}
	}
	if !found {
		t.Fatalf("provisional entry not searchable: uids=%v pack=%q", pack.UIDs, pack.Pack)
	}

	// One agent repeating itself is not corroboration.
	for i := 0; i < 2; i++ {
		if _, err := svc.Feedback(ctxA, core.FeedbackInput{UID: rec.UID, Outcome: "helpful"}); err != nil {
			t.Fatal(err)
		}
	}
	got, err := svc.Get(ctxA, core.GetInput{UID: rec.UID})
	if err != nil {
		t.Fatal(err)
	}
	if trust := got.Entry["trust"]; trust != "proposed" {
		t.Fatalf("one agent must not promote its own claim, trust=%v", trust)
	}

	// A second, distinct agent is the corroboration signal.
	if _, err := svc.Feedback(ctxB, core.FeedbackInput{UID: rec.UID, Outcome: "helpful"}); err != nil {
		t.Fatal(err)
	}
	got, err = svc.Get(ctxB, core.GetInput{UID: rec.UID})
	if err != nil {
		t.Fatal(err)
	}
	if trust := got.Entry["trust"]; trust != "active" {
		t.Fatalf("after two distinct agents trust=%v want active", trust)
	}

	// Caller provenance must reach the audit trail.
	rows, err := st.ListAudit(ctxA, 0, 100)
	if err != nil {
		t.Fatal(err)
	}
	var wrote bool
	for _, row := range rows {
		if row.TargetUID == rec.UID && row.Action == "write" && row.Detail == "provisional" {
			wrote = true
			if row.Agent != "pytest-a" || row.SessionID != "session-1" {
				t.Fatalf("audit caller provenance = %q/%q, want pytest-a/session-1", row.Agent, row.SessionID)
			}
		}
	}
	if !wrote {
		t.Fatalf("no write audit row for %s", rec.UID)
	}
}
