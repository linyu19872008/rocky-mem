package core_test

import (
	"testing"
	"time"

	"github.com/linyu19872008/rocky-mem/internal/core"
)

func TestAnalyticsSummaryAndSeries(t *testing.T) {
	svc, _, ctx := newAuditService(t)
	now := time.Now()
	from := now.Add(-time.Hour).Unix()
	to := now.Add(time.Hour).Unix()

	mem, err := svc.Remember(ctx, core.RememberInput{
		Title: "analytics cache key", Body: "cache key uses the analytics prefix", Scope: "global",
	})
	if err != nil {
		t.Fatal(err)
	}
	rec, err := svc.Record(ctx, core.RecordInput{
		Title: "analytics retry bug", ExpType: "pitfall", Symptom: "retry storm",
		RootCause: "missing jitter", Fix: "add jitter", AppliesWhen: "retry storm", Outcome: "success", Confidence: 0.9,
		Scope: "global", Evidence: []core.EvidenceIn{{Type: "quote", Text: "retry storm reproduced"}},
	})
	if err != nil || rec.Trust != "active" {
		t.Fatalf("record = %+v, %v", rec, err)
	}
	if _, err := svc.Search(ctx, core.SearchInput{Query: "analytics cache"}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Search(ctx, core.SearchInput{Query: "no-such-analytics-query"}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.GapResolve(ctx, core.GapResolveInput{
		Query: "no-such-analytics-query", Action: "resolve", Note: "covered", UID: rec.UID,
	}); err != nil {
		t.Fatal(err)
	}

	out, err := svc.Analytics(ctx, core.AnalyticsInput{From: from, To: to, Bucket: "day", TZOffset: 0})
	if err != nil {
		t.Fatal(err)
	}
	if out.Summary.ActiveTotal < 2 || out.Summary.ActiveMemory < 1 || out.Summary.ActiveExperience < 1 {
		t.Fatalf("active summary = %+v", out.Summary)
	}
	if out.Summary.Created < 2 || out.Summary.Searches != 2 {
		t.Fatalf("created/searches = %+v", out.Summary)
	}
	if out.Summary.ZeroHitRate == nil || *out.Summary.ZeroHitRate != 0.5 {
		t.Fatalf("zero-hit rate = %v", out.Summary.ZeroHitRate)
	}
	if out.Summary.HitRate == nil || *out.Summary.HitRate != 0.5 {
		t.Fatalf("hit rate = %v", out.Summary.HitRate)
	}
	if out.Summary.OpenGaps != 0 || out.Summary.ResolvedGaps != 1 {
		t.Fatalf("gap summary = %+v", out.Summary)
	}
	if len(out.Series.Buckets) != 1 {
		t.Fatalf("buckets = %+v", out.Series.Buckets)
	}
	total := 0
	for _, n := range out.Series.Search.Total {
		total += n
	}
	if total != 2 {
		t.Fatalf("series search total = %d", total)
	}
	if mem.UID == "" || out.Breakdown.Trust == nil {
		t.Fatalf("missing breakdown: %+v", out.Breakdown)
	}
}
