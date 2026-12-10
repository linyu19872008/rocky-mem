package core_test

import (
	"context"
	"path/filepath"
	"strings"
	"testing"

	"github.com/linyu19872008/rocky-mem/internal/core"
	"github.com/linyu19872008/rocky-mem/internal/store"
	"github.com/linyu19872008/rocky-mem/internal/store/sqlite"
)

func TestRateExperienceAggregatesPerAgent(t *testing.T) {
	st, err := sqlite.Open(filepath.Join(t.TempDir(), "rating.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	ctx := context.Background()
	if _, err := st.EnsureLocalUser(ctx); err != nil {
		t.Fatal(err)
	}
	svc := &core.Service{Store: st}
	rec, err := svc.Record(ctx, core.RecordInput{
		Title: "rating test", ExpType: "howto", AppliesWhen: "always",
		Outcome: "success", Confidence: 0.8, Scope: "global",
		Evidence: []core.EvidenceIn{{Type: "quote", Text: "rating evidence"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	a := store.WithCaller(ctx, store.Caller{Agent: "agent-a"})
	r1, err := svc.Rate(a, core.RateInput{UID: rec.UID, Score: 9.0})
	if err != nil {
		t.Fatal(err)
	}
	if r1.RatingCount != 1 || r1.RatingAvg != 9.0 {
		t.Fatalf("first rating = %+v", r1)
	}
	r2, err := svc.Rate(a, core.RateInput{UID: rec.UID, Score: 8.0})
	if err != nil {
		t.Fatal(err)
	}
	if r2.RatingCount != 1 || r2.RatingAvg != 8.0 {
		t.Fatalf("updated rating = %+v", r2)
	}
	b := store.WithCaller(ctx, store.Caller{Agent: "agent-b"})
	r3, err := svc.Rate(b, core.RateInput{UID: rec.UID, Score: 10.0})
	if err != nil {
		t.Fatal(err)
	}
	if r3.RatingCount != 2 || r3.RatingAvg != 9.0 {
		t.Fatalf("second agent = %+v", r3)
	}
	if r3.Receipt == nil || !strings.Contains(r3.Receipt.Summary, "average 9.0") || !strings.Contains(r3.Receipt.Display, r3.UID) {
		t.Fatalf("receipt missing: %+v", r3.Receipt)
	}
	if _, err := svc.Rate(b, core.RateInput{UID: rec.UID, Score: 10.1}); err == nil {
		t.Fatal("expected out-of-range score to fail")
	}
	if _, err := svc.Rate(b, core.RateInput{UID: "m_missing", Score: 5}); err == nil {
		t.Fatal("expected memory uid to fail")
	}
}

func TestRatingAffectsSearchOrder(t *testing.T) {
	st, err := sqlite.Open(filepath.Join(t.TempDir(), "rank.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	ctx := context.Background()
	if _, err := st.EnsureLocalUser(ctx); err != nil {
		t.Fatal(err)
	}
	svc := &core.Service{Store: st}
	mk := func(title, symptom, fix string) string {
		rec, err := svc.Record(ctx, core.RecordInput{
			Title: title, ExpType: "howto", Symptom: symptom, Fix: fix,
			AppliesWhen: "ranking test", Outcome: "success", Confidence: 0.8, Scope: "global",
			Evidence: []core.EvidenceIn{{Type: "quote", Text: "ranking evidence " + title}},
		})
		if err != nil {
			t.Fatal(err)
		}
		return rec.UID
	}
	a := mk("ranking alpha", "alpha symptom", "alpha fix")
	mk("ranking beta", "beta symptom", "beta fix")
	agent := store.WithCaller(ctx, store.Caller{Agent: "ranker"})
	if _, err := svc.Rate(agent, core.RateInput{UID: a, Score: 10}); err != nil {
		t.Fatal(err)
	}
	pack, err := svc.Search(ctx, core.SearchInput{Query: "ranking", IncludeProposed: true, BudgetTokens: 1200})
	if err != nil {
		t.Fatal(err)
	}
	if len(pack.Hits) < 2 {
		t.Fatalf("expected two hits, got %+v", pack.Hits)
	}
	if pack.Hits[0].UID != a {
		t.Fatalf("rated entry did not rank first: %+v", pack.Hits)
	}
	if pack.Hits[0].RatingCount != 1 || pack.Hits[0].RatingAvg != 10 {
		t.Fatalf("rating not exposed in hit: %+v", pack.Hits[0])
	}
}
