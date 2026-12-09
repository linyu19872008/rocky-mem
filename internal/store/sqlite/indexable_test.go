package sqlite_test

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/linyu19872008/rocky-mem/internal/store"
	"github.com/linyu19872008/rocky-mem/internal/store/sqlite"
)

// Falsified entries are removed from search_doc when the trust changes, so
// reindex must not put them back. Doctor uses the same predicate; otherwise a
// falsified row without a doc reports permanent drift.
func TestListIndexableExperiencesExcludesFalsified(t *testing.T) {
	st, err := sqlite.Open(filepath.Join(t.TempDir(), "indexable.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	ctx := context.Background()
	if _, err := st.EnsureLocalUser(ctx); err != nil {
		t.Fatal(err)
	}

	insert := func(uid, trust string) {
		_, err := st.InsertExperience(ctx, store.Experience{
			UID: uid, ExpType: "howto", Scope: "global", Title: uid,
			Outcome: "success", Confidence: 0.5, Trust: trust, Lang: "und", Sensitivity: 2,
		})
		if err != nil {
			t.Fatalf("insert %s: %v", uid, err)
		}
	}
	insert("e_active", "active")
	insert("e_proposed", "proposed")
	insert("e_contested", "contested")
	insert("e_falsified", "falsified")
	insert("e_archived", "archived")

	got, err := st.ListIndexableExperiences(ctx)
	if err != nil {
		t.Fatal(err)
	}
	byUID := map[string]bool{}
	for _, e := range got {
		byUID[e.UID] = true
	}
	for _, want := range []string{"e_active", "e_proposed", "e_contested"} {
		if !byUID[want] {
			t.Fatalf("missing indexable %s: %+v", want, byUID)
		}
	}
	for _, unwanted := range []string{"e_falsified", "e_archived"} {
		if byUID[unwanted] {
			t.Fatalf("%s must not be indexable: %+v", unwanted, byUID)
		}
	}
}
