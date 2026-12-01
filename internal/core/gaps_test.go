package core_test

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/linyu19872008/rocky-mem/internal/core"
	"github.com/linyu19872008/rocky-mem/internal/store"
	"github.com/linyu19872008/rocky-mem/internal/store/sqlite"
)

func TestGapsRecordsZeroHitQueries(t *testing.T) {
	dir := t.TempDir()
	st, err := sqlite.Open(filepath.Join(dir, "gaps.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	ctx := store.WithCaller(context.Background(), store.Caller{Agent: "pytest"})
	if _, err := st.EnsureLocalUser(ctx); err != nil {
		t.Fatal(err)
	}
	svc := &core.Service{Store: st}

	if _, err := svc.Search(ctx, core.SearchInput{Query: "missing-topic-xyz", IncludeProposed: true}); err != nil {
		t.Fatal(err)
	}
	out, err := svc.Gaps(ctx, 0, 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(out.Items) != 1 || out.Items[0].Query != "missing-topic-xyz" || out.Items[0].Count != 1 {
		t.Fatalf("gaps = %+v", out.Items)
	}
}
