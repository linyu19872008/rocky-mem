package core_test

import (
	"context"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/linyu19872008/rocky-mem/internal/core"
	"github.com/linyu19872008/rocky-mem/internal/store"
	"github.com/linyu19872008/rocky-mem/internal/store/sqlite"
)

// auditFixtures seeds four rows across two timestamps so the until/cursor
// filters have something real to separate. Rows inserted through InsertAudit
// take ts from the clock, so the second group is written after a one-second
// gap — the smallest honest way to get two distinct seconds without a test-only
// clock injection point in the store.
func auditFixtures(t *testing.T, st *sqlite.DB) (oldTS int64) {
	t.Helper()
	ctx := store.WithCaller(context.Background(), store.Caller{Agent: "agent-a", SessionID: "s-1"})
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatalf("insert audit: %v", err)
		}
	}
	must(st.InsertAudit(ctx, "read", "experience", nil, "e_old", "mem_search:turborepo cache"))
	must(st.InsertAudit(ctx, "write", "memory", nil, "m_old", "review:approve"))
	rows, total, err := st.ListAuditQuery(context.Background(), store.AuditQuery{Since: 1, Limit: 10})
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	if len(rows) != 2 || total != 2 {
		t.Fatalf("seed rows = %d total = %d", len(rows), total)
	}
	oldTS = rows[0].TS

	time.Sleep(1100 * time.Millisecond)
	must(st.InsertAudit(ctx, "read", "experience", nil, "e_new", `json:{"v":1,"kind":"ingest","filename":"Build-Log.md"}`))
	must(st.InsertAudit(ctx, "write", "source", nil, "s_new", "json:{\"v\":1,\"kind\":\"ingest\"}"))
	return oldTS
}

func TestActivityQueryFiltersAndPaging(t *testing.T) {
	dir := t.TempDir()
	st, err := sqlite.Open(filepath.Join(dir, "activity.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	ctx := context.Background()
	if _, err := st.EnsureLocalUser(ctx); err != nil {
		t.Fatal(err)
	}
	svc := core.NewService(st)
	oldTS := auditFixtures(t, st)

	all, err := svc.ActivityQuery(ctx, core.ActivityInput{Since: 1, Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	if all.Total != 4 || len(all.Items) != 4 {
		t.Fatalf("total=%d items=%d, want 4/4", all.Total, len(all.Items))
	}
	if all.Truncated || all.NextCursor != "" {
		t.Fatalf("complete page must not truncate: %+v", all)
	}
	// Newest first: ts desc, then id desc.
	for i := 1; i < len(all.Items); i++ {
		prev, cur := all.Items[i-1], all.Items[i]
		if prev.TS < cur.TS || (prev.TS == cur.TS && prev.ID < cur.ID) {
			t.Fatalf("not newest-first at %d: %+v then %+v", i, prev, cur)
		}
	}

	byAction, err := svc.ActivityQuery(ctx, core.ActivityInput{Since: 1, Action: "read"})
	if err != nil {
		t.Fatal(err)
	}
	if byAction.Total != 2 || len(byAction.Items) != 2 {
		t.Fatalf("action filter total=%d items=%d, want 2", byAction.Total, len(byAction.Items))
	}
	for _, r := range byAction.Items {
		if r.Action != "read" {
			t.Fatalf("unexpected action %q", r.Action)
		}
	}

	byTarget, err := svc.ActivityQuery(ctx, core.ActivityInput{Since: 1, TargetUID: "e_new"})
	if err != nil {
		t.Fatal(err)
	}
	if byTarget.Total != 1 || byTarget.Items[0].TargetUID != "e_new" {
		t.Fatalf("target filter = %+v", byTarget)
	}

	// Q matches detail case-insensitively, and must not match on ts/id.
	byQ, err := svc.ActivityQuery(ctx, core.ActivityInput{Since: 1, Q: "BUILD-LOG"})
	if err != nil {
		t.Fatal(err)
	}
	if byQ.Total != 1 || byQ.Items[0].TargetUID != "e_new" {
		t.Fatalf("q filter = %+v", byQ)
	}
	noQ, err := svc.ActivityQuery(ctx, core.ActivityInput{Since: 1, Q: "nothing-matches-this"})
	if err != nil {
		t.Fatal(err)
	}
	if noQ.Total != 0 || len(noQ.Items) != 0 {
		t.Fatalf("empty q should match nothing: %+v", noQ)
	}

	// until is inclusive and is an upper bound: cutting at the older group's
	// timestamp keeps that group and drops the newer one.
	if all.Items[0].TS <= oldTS {
		t.Fatalf("fixture timestamps are not distinct: old=%d newest=%d", oldTS, all.Items[0].TS)
	}
	until, err := svc.ActivityQuery(ctx, core.ActivityInput{Since: 1, Until: oldTS})
	if err != nil {
		t.Fatal(err)
	}
	if until.Total != 2 {
		t.Fatalf("until=%d total=%d, want 2 (the first group)", oldTS, until.Total)
	}
	for _, r := range until.Items {
		if r.TS > oldTS {
			t.Fatalf("row ts %d above until %d", r.TS, oldTS)
		}
	}
	// One second earlier than the first row: nothing is older, so the upper
	// bound alone empties the result.
	empty, err := svc.ActivityQuery(ctx, core.ActivityInput{Since: 1, Until: oldTS - 1})
	if err != nil {
		t.Fatal(err)
	}
	if empty.Total != 0 {
		t.Fatalf("until below every row total = %d, want 0", empty.Total)
	}
	// since is a lower bound: starting after the first group drops it.
	newer, err := svc.ActivityQuery(ctx, core.ActivityInput{Since: oldTS + 1})
	if err != nil {
		t.Fatal(err)
	}
	if newer.Total != 2 {
		t.Fatalf("since=%d total=%d, want 2 (the second group)", oldTS+1, newer.Total)
	}

	// Keyset paging: two pages, no duplicates, no gaps, stable total.
	page1, err := svc.ActivityQuery(ctx, core.ActivityInput{Since: 1, Limit: 2})
	if err != nil {
		t.Fatal(err)
	}
	if page1.Total != 4 || len(page1.Items) != 2 || !page1.Truncated {
		t.Fatalf("page1 = %+v", page1)
	}
	if page1.NextCursor != cursorOf(page1.Items[1]) {
		t.Fatalf("next_cursor %q, want %q", page1.NextCursor, cursorOf(page1.Items[1]))
	}
	ts, id, err := core.ParseActivityCursor(page1.NextCursor)
	if err != nil {
		t.Fatal(err)
	}
	page2, err := svc.ActivityQuery(ctx, core.ActivityInput{Since: 1, Limit: 2, BeforeTS: ts, BeforeID: id})
	if err != nil {
		t.Fatal(err)
	}
	if page2.Total != 4 || len(page2.Items) != 2 {
		t.Fatalf("page2 = %+v", page2)
	}
	// The tail must not advertise another page just because total spans all
	// pages: a client that trusts truncated would issue one empty request.
	if page2.Truncated || page2.NextCursor != "" {
		t.Fatalf("tail page must be terminal: %+v", page2)
	}
	seen := map[int64]bool{}
	for _, r := range append(page1.Items, page2.Items...) {
		if seen[r.ID] {
			t.Fatalf("duplicate row %d across pages", r.ID)
		}
		seen[r.ID] = true
	}
	if len(seen) != 4 {
		t.Fatalf("paged rows = %d, want 4", len(seen))
	}

	if _, _, err := core.ParseActivityCursor("not-a-cursor"); err == nil {
		t.Fatal("malformed cursor must error")
	}
	if _, _, err := core.ParseActivityCursor("12:bad"); err == nil {
		t.Fatal("non-numeric cursor id must error")
	}
}

func TestActivityQueryClampsLimitAndDefaultsSince(t *testing.T) {
	dir := t.TempDir()
	st, err := sqlite.Open(filepath.Join(dir, "activity2.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	ctx := context.Background()
	if _, err := st.EnsureLocalUser(ctx); err != nil {
		t.Fatal(err)
	}
	svc := core.NewService(st)
	if err := st.InsertAudit(ctx, "read", "experience", nil, "e_1", "mem_search:old"); err != nil {
		t.Fatal(err)
	}
	res, err := svc.ActivityQuery(ctx, core.ActivityInput{Limit: 5000})
	if err != nil {
		t.Fatal(err)
	}
	// Limit is clamped to 1000; the single fresh row is visible.
	if res.Total != 1 || len(res.Items) != 1 {
		t.Fatalf("res = %+v", res)
	}
	if !strings.Contains(res.Items[0].Detail, "mem_search:") {
		t.Fatalf("unexpected row %+v", res.Items[0])
	}
}

func cursorOf(r store.AuditRow) string {
	return core.FormatActivityCursor(r.TS, r.ID)
}
