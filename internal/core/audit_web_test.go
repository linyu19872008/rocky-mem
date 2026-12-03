package core_test

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/linyu19872008/rocky-mem/internal/core"
	"github.com/linyu19872008/rocky-mem/internal/store"
	"github.com/linyu19872008/rocky-mem/internal/store/sqlite"
)

func TestWebGetDoesNotWriteReadAudit(t *testing.T) {
	st, err := sqlite.Open(filepath.Join(t.TempDir(), "web-audit.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	agentCtx := store.WithCaller(context.Background(), store.Caller{Agent: "agent-a", SessionID: "s1"})
	webCtx := store.WithCaller(context.Background(), store.Caller{Agent: "web", SessionID: "s1"})
	svc := core.NewService(st)
	rec, err := svc.Record(agentCtx, core.RecordInput{
		Title: "web read audit test", ExpType: "howto", Scope: "session",
		Evidence: []core.EvidenceIn{{Type: "quote", Text: "observed"}},
	})
	if err != nil {
		t.Fatal(err)
	}

	reads := func() int {
		rows, total, err := st.ListAuditQuery(context.Background(), store.AuditQuery{
			Since: 1, Action: "read", TargetUID: rec.UID, Limit: 10,
		})
		if err != nil {
			t.Fatal(err)
		}
		if len(rows) != total {
			t.Fatalf("rows=%d total=%d", len(rows), total)
		}
		return total
	}

	if _, err := svc.Get(webCtx, core.GetInput{UID: rec.UID}); err != nil {
		t.Fatal(err)
	}
	if got := reads(); got != 0 {
		t.Fatalf("web get wrote %d read audit rows, want 0", got)
	}

	if _, err := svc.Get(agentCtx, core.GetInput{UID: rec.UID}); err != nil {
		t.Fatal(err)
	}
	if got := reads(); got != 1 {
		t.Fatalf("agent get read audit rows=%d, want 1", got)
	}
}

func TestActivityExcludeWebViews(t *testing.T) {
	st, err := sqlite.Open(filepath.Join(t.TempDir(), "web-view-filter.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	svc := core.NewService(st)
	webCtx := store.WithCaller(context.Background(), store.Caller{Agent: "web"})
	agentCtx := store.WithCaller(context.Background(), store.Caller{Agent: "agent-a"})
	for _, ctx := range []context.Context{webCtx, agentCtx} {
		if err := st.InsertAudit(ctx, "read", "experience", nil, "e_filter", "mem_get"); err != nil {
			t.Fatal(err)
		}
	}
	all, err := svc.ActivityQuery(context.Background(), core.ActivityInput{Since: 1, Action: "read", TargetUID: "e_filter", Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	if all.Total != 2 {
		t.Fatalf("all total=%d, want 2", all.Total)
	}
	filtered, err := svc.ActivityQuery(context.Background(), core.ActivityInput{
		Since: 1, Action: "read", TargetUID: "e_filter", Limit: 10, ExcludeWebViews: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	if filtered.Total != 1 || len(filtered.Items) != 1 {
		t.Fatalf("filtered = %+v, want exactly the agent row", filtered)
	}
	if filtered.Items[0].Agent != "agent-a" {
		t.Fatalf("filtered agent = %q", filtered.Items[0].Agent)
	}
}
