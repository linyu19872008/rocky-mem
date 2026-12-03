package core_test

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/linyu19872008/rocky-mem/internal/core"
	"github.com/linyu19872008/rocky-mem/internal/store"
	"github.com/linyu19872008/rocky-mem/internal/store/sqlite"
)

func TestMapReturnsFactEdgesWithoutRawText(t *testing.T) {
	st, err := sqlite.Open(filepath.Join(t.TempDir(), "map.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	ctx := store.WithCaller(context.Background(), store.Caller{Agent: "map-test"})
	svc := core.NewService(st)

	rec, err := svc.Record(ctx, core.RecordInput{
		Title: "map edge test", ExpType: "pitfall", Scope: "session",
		Evidence: []core.EvidenceIn{{Type: "quote", Text: "observed the map edge test"}},
		Tags:     []string{"map", "test"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Remember(ctx, core.RememberInput{
		Title: "map memory", Body: "map memory body", Scope: "session", Tags: []string{"map"},
	}); err != nil {
		t.Fatal(err)
	}

	out, err := svc.Map(ctx, core.MapInput{Limit: 50})
	if err != nil {
		t.Fatal(err)
	}
	if len(out.Nodes) != 2 {
		t.Fatalf("nodes = %d, want 2", len(out.Nodes))
	}
	if out.Stats.Evidence != 1 {
		t.Fatalf("evidence = %d, want 1", out.Stats.Evidence)
	}
	if out.Stats.Tags != 2 {
		t.Fatalf("tags = %d, want 2", out.Stats.Tags)
	}
	var tagged, scoped bool
	for _, e := range out.Edges {
		if e.Kind == "tagged" && e.Source == rec.UID {
			tagged = true
		}
	}
	for _, n := range out.Nodes {
		if n.UID == rec.UID {
			scoped = n.Evidence == 1 && n.Channels["agent"] == 1
		}
	}
	if !tagged || !scoped {
		t.Fatalf("edges/nodes incomplete: tagged=%v scoped=%v", tagged, scoped)
	}
}
