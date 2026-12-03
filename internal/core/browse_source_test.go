package core_test

import (
	"context"
	"fmt"
	"path/filepath"
	"testing"

	"github.com/linyu19872008/rocky-mem/internal/core"
	"github.com/linyu19872008/rocky-mem/internal/store/sqlite"
)

func TestBrowseIncludesSourcesOnlyWhenAsked(t *testing.T) {
	dir := t.TempDir()
	st, err := sqlite.Open(filepath.Join(dir, "browse-source.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	ctx := context.Background()
	if _, err := st.EnsureLocalUser(ctx); err != nil {
		t.Fatal(err)
	}
	svc := core.NewService(st)

	if _, err := svc.Remember(ctx, core.RememberInput{
		Title: "package manager", Body: "Use pnpm.", MemKey: "pkg", MemType: "pref",
	}); err != nil {
		t.Fatal(err)
	}
	ing, err := svc.IngestConfirm(ctx, core.IngestConfirmInput{
		Redacted: "build log line\n\nsecond paragraph", Filename: "build-log.md", Mode: core.ModeCorpus,
	})
	if err != nil {
		t.Fatal(err)
	}
	if ing.SourceUID == "" || ing.ChunkCount == 0 {
		t.Fatalf("ingest = %+v", ing)
	}

	// Default kinds stay memory+experience: adding source here would silently
	// change what every existing client sees.
	def, err := svc.Browse(ctx, core.BrowseInput{Limit: 20})
	if err != nil {
		t.Fatal(err)
	}
	for _, it := range def.Items {
		if it.Kind == "source" {
			t.Fatalf("default browse leaked a source: %+v", it)
		}
	}
	if def.Total != 1 {
		t.Fatalf("default total = %d, want 1 memory", def.Total)
	}

	onlySrc, err := svc.Browse(ctx, core.BrowseInput{Kinds: []string{"source"}})
	if err != nil {
		t.Fatal(err)
	}
	if onlySrc.Total != 1 || len(onlySrc.Items) != 1 {
		t.Fatalf("source browse = %+v", onlySrc)
	}
	it := onlySrc.Items[0]
	if it.UID != ing.SourceUID || it.Kind != "source" {
		t.Fatalf("source item = %+v, want uid %s", it, ing.SourceUID)
	}
	if it.Subtype != "plain" {
		t.Fatalf("subtype = %q, want the source format", it.Subtype)
	}
	if want := fmt.Sprintf("%d chunks", ing.ChunkCount); it.Preview != want {
		t.Fatalf("preview = %q, want %q", it.Preview, want)
	}
	if it.UpdatedAt == 0 || it.Lang == "" {
		t.Fatalf("source item missing updated_at/lang: %+v", it)
	}

	// q and lang filters apply to sources like any other kind.
	hit, err := svc.Browse(ctx, core.BrowseInput{Kinds: []string{"source"}, Q: "BUILD-LOG"})
	if err != nil {
		t.Fatal(err)
	}
	if hit.Total != 1 {
		t.Fatalf("q hit total = %d", hit.Total)
	}
	miss, err := svc.Browse(ctx, core.BrowseInput{Kinds: []string{"source"}, Q: "no-such-source"})
	if err != nil {
		t.Fatal(err)
	}
	if miss.Total != 0 {
		t.Fatalf("q miss total = %d", miss.Total)
	}
	langHit, err := svc.Browse(ctx, core.BrowseInput{Kinds: []string{"source"}, Lang: "und"})
	if err != nil {
		t.Fatal(err)
	}
	if langHit.Total != 1 {
		t.Fatalf("lang hit total = %d", langHit.Total)
	}
	langMiss, err := svc.Browse(ctx, core.BrowseInput{Kinds: []string{"source"}, Lang: "zh"})
	if err != nil {
		t.Fatal(err)
	}
	if langMiss.Total != 0 {
		t.Fatalf("lang miss total = %d", langMiss.Total)
	}

	// Mixed listing still sorts and paginates as one set.
	both, err := svc.Browse(ctx, core.BrowseInput{Kinds: []string{"memory", "source"}, Limit: 1})
	if err != nil {
		t.Fatal(err)
	}
	if both.Total != 2 || len(both.Items) != 1 {
		t.Fatalf("mixed page = total %d items %d", both.Total, len(both.Items))
	}
}
