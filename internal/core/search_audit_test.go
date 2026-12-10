package core_test

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"github.com/linyu19872008/rocky-mem/internal/auditdetail"
	"github.com/linyu19872008/rocky-mem/internal/core"
	"github.com/linyu19872008/rocky-mem/internal/store"
	"github.com/linyu19872008/rocky-mem/internal/store/sqlite"
)

func newAuditService(t *testing.T) (*core.Service, *sqlite.DB, context.Context) {
	t.Helper()
	dir := t.TempDir()
	st, err := sqlite.Open(filepath.Join(dir, "audit.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	ctx := store.WithCaller(context.Background(), store.Caller{Agent: "pytest"})
	if _, err := st.EnsureLocalUser(ctx); err != nil {
		t.Fatal(err)
	}
	return core.NewService(st), st, ctx
}

func readRows(t *testing.T, st *sqlite.DB, ctx context.Context) []store.AuditRow {
	t.Helper()
	rows, err := st.ListAudit(ctx, 0, 100)
	if err != nil {
		t.Fatal(err)
	}
	var out []store.AuditRow
	for _, row := range rows {
		if row.Action == "read" {
			out = append(out, row)
		}
	}
	return out
}

func TestSearchWritesOneAuditRowPerCall(t *testing.T) {
	svc, st, ctx := newAuditService(t)

	if _, err := svc.Search(ctx, core.SearchInput{Query: "no-such-topic-qqzz"}); err != nil {
		t.Fatal(err)
	}
	rows := readRows(t, st, ctx)
	if len(rows) != 1 {
		t.Fatalf("read audit rows = %d, want 1: %+v", len(rows), rows)
	}
	d, ok := auditdetail.Parse(rows[0].Detail)
	if !ok || d.Kind != auditdetail.KindSearch {
		t.Fatalf("detail = %q (%+v)", rows[0].Detail, d)
	}
	if !d.HasCounts || d.Matched != 0 || d.Returned != 0 {
		t.Fatalf("counts = %+v", d)
	}
	if !d.IsMiss() {
		t.Fatal("zero-hit search must be a gap")
	}
	if d.Query != "no-such-topic-qqzz" {
		t.Fatalf("query = %q", d.Query)
	}
}

func TestSearchRecordsHitCounts(t *testing.T) {
	svc, st, ctx := newAuditService(t)
	if _, err := svc.Remember(ctx, core.RememberInput{
		Title: "zebrafish cache keys", Body: "cache keys live in the zebrafish service", Scope: "global",
	}); err != nil {
		t.Fatal(err)
	}
	out, err := svc.Search(ctx, core.SearchInput{Query: "zebrafish"})
	if err != nil {
		t.Fatal(err)
	}
	if len(out.UIDs) == 0 {
		t.Fatalf("search returned nothing: %+v", out)
	}
	rows := readRows(t, st, ctx)
	if len(rows) != 1 {
		t.Fatalf("read audit rows = %d, want 1: %+v", len(rows), rows)
	}
	d, ok := auditdetail.Parse(rows[0].Detail)
	if !ok || !d.HasCounts {
		t.Fatalf("detail = %q (%+v)", rows[0].Detail, d)
	}
	if d.Matched == 0 || d.Returned == 0 || d.Matched < d.Returned {
		t.Fatalf("counts = %+v", d)
	}
	if d.IsMiss() {
		t.Fatal("search with hits must not be a gap")
	}
}

func TestContextWritesOneAuditRowWithCounts(t *testing.T) {
	svc, st, ctx := newAuditService(t)
	if _, err := svc.Remember(ctx, core.RememberInput{
		Title: "use pnpm", Body: "package manager is pnpm", Scope: "global",
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Context(ctx, core.ContextInput{}); err != nil {
		t.Fatal(err)
	}
	rows := readRows(t, st, ctx)
	if len(rows) != 1 {
		t.Fatalf("read audit rows = %d, want 1: %+v", len(rows), rows)
	}
	d, ok := auditdetail.Parse(rows[0].Detail)
	if !ok || d.Kind != auditdetail.KindContext || !d.HasCounts {
		t.Fatalf("detail = %q (%+v)", rows[0].Detail, d)
	}
	if d.Returned < 1 || d.Memories < 1 {
		t.Fatalf("counts = %+v", d)
	}
}

func TestGapResolveHidesAndReopens(t *testing.T) {
	svc, st, ctx := newAuditService(t)
	if _, err := svc.Search(ctx, core.SearchInput{Query: "gap-q-1"}); err != nil {
		t.Fatal(err)
	}
	if _, err := st.InsertExperience(ctx, store.Experience{
		UID: "e_cover", ExpType: "howto", Scope: "global", Title: "cover",
		Outcome: "success", Confidence: 0.8, Trust: "active", Lang: "und", Sensitivity: 2,
	}); err != nil {
		t.Fatal(err)
	}
	gaps, err := svc.Gaps(ctx, 0, 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(gaps.Items) != 1 || gaps.Items[0].Status != "open" {
		t.Fatalf("gaps = %+v", gaps.Items)
	}
	if gaps.Counts.Open != 1 || gaps.Counts.Resolved != 0 || gaps.Counts.Ignored != 0 {
		t.Fatalf("counts = %+v", gaps.Counts)
	}
	if _, err := svc.GapResolve(ctx, core.GapResolveInput{Query: "gap-q-1", Action: "resolve"}); err == nil {
		t.Fatal("note must be required")
	}
	if _, err := svc.GapResolve(ctx, core.GapResolveInput{Query: "gap-q-1", Action: "resolve", Note: "covered"}); err == nil {
		t.Fatal("resolved gap must carry the covering uid")
	}
	if _, err := svc.GapResolve(ctx, core.GapResolveInput{
		Query: "gap-q-1", Action: "resolve", Note: "covered by e_cover", UID: "e_cover",
	}); err != nil {
		t.Fatal(err)
	}
	open, err := svc.Gaps(ctx, 0, 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(open.Items) != 0 {
		t.Fatalf("resolved gap still visible: %+v", open.Items)
	}
	all, err := svc.GapsQuery(ctx, core.GapsInput{Since: 0, Limit: 10, IncludeResolved: true})
	if err != nil {
		t.Fatal(err)
	}
	if len(all.Items) != 1 || all.Items[0].Status != "resolved" || all.Items[0].Note != "covered by e_cover" || all.Items[0].ResolvedBy != "e_cover" {
		t.Fatalf("all gaps = %+v", all.Items)
	}
	if all.Counts.Open != 0 || all.Counts.Resolved != 1 || all.Counts.Ignored != 0 {
		t.Fatalf("all counts = %+v", all.Counts)
	}
	only, err := svc.GapsQuery(ctx, core.GapsInput{Since: 0, Limit: 10, Status: "resolved"})
	if err != nil {
		t.Fatal(err)
	}
	if len(only.Items) != 1 || only.Items[0].Status != "resolved" || only.Counts.Resolved != 1 {
		t.Fatalf("status filter = %+v", only)
	}
	if _, err := svc.GapsQuery(ctx, core.GapsInput{Since: 0, Status: "bogus"}); err == nil {
		t.Fatal("unknown status must fail")
	}

	// A miss after the ruling reopens the gap: silencing it must not hide new
	// evidence.
	time.Sleep(1100 * time.Millisecond)
	if _, err := svc.Search(ctx, core.SearchInput{Query: "gap-q-1"}); err != nil {
		t.Fatal(err)
	}
	reopened, err := svc.Gaps(ctx, 0, 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(reopened.Items) != 1 || reopened.Items[0].Status != "open" || reopened.Items[0].Count != 2 {
		t.Fatalf("reopened gaps = %+v", reopened.Items)
	}
	if reopened.Counts.Open != 1 || reopened.Counts.Resolved != 0 {
		t.Fatalf("reopened counts = %+v", reopened.Counts)
	}
}

func TestGapsStillReadsLegacyMissRows(t *testing.T) {
	svc, st, ctx := newAuditService(t)
	if err := st.InsertAudit(ctx, "read", "pack", nil, "", "search_miss:legacy-query"); err != nil {
		t.Fatal(err)
	}
	if err := st.InsertAudit(ctx, "read", "pack", nil, "", "mem_search:legacy-hit"); err != nil {
		t.Fatal(err)
	}
	gaps, err := svc.Gaps(ctx, 0, 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(gaps.Items) != 1 || gaps.Items[0].Query != "legacy-query" || gaps.Items[0].Count != 1 {
		t.Fatalf("gaps = %+v", gaps.Items)
	}
}

func TestZeroHitAuditReportsStandingContext(t *testing.T) {
	svc, st, ctx := newAuditService(t)
	if _, err := svc.Remember(ctx, core.RememberInput{
		Title: "standing preference", Body: "always include this preference",
		MemKey: "standing_pref", MemType: "pref", Scope: "global",
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Search(ctx, core.SearchInput{Query: "no-such-standing-query"}); err != nil {
		t.Fatal(err)
	}
	rows := readRows(t, st, ctx)
	if len(rows) != 1 {
		t.Fatalf("rows = %d", len(rows))
	}
	d, ok := auditdetail.Parse(rows[0].Detail)
	if !ok || d.Kind != auditdetail.KindSearch {
		t.Fatalf("detail = %+v", d)
	}
	if d.Matched != 0 || d.Returned != 1 || d.Standing != 1 {
		t.Fatalf("pack counts = matched:%d returned:%d standing:%d", d.Matched, d.Returned, d.Standing)
	}
}
