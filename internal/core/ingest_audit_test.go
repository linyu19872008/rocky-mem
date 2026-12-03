package core_test

import (
	"context"
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"

	"github.com/linyu19872008/rocky-mem/internal/core"
	"github.com/linyu19872008/rocky-mem/internal/store"
	"github.com/linyu19872008/rocky-mem/internal/store/sqlite"
	"github.com/linyu19872008/rocky-mem/internal/textnorm"
)

// ingestDetail mirrors the audit envelope IngestConfirm writes.
type ingestDetail struct {
	V         int    `json:"v"`
	Kind      string `json:"kind"`
	Mode      string `json:"mode"`
	Filename  string `json:"filename"`
	Chunks    int    `json:"chunks"`
	Hash      string `json:"hash"`
	Unchanged bool   `json:"unchanged"`
}

func decodeIngestDetail(t *testing.T, detail string) ingestDetail {
	t.Helper()
	if !strings.HasPrefix(detail, "json:") {
		t.Fatalf("ingest detail must be a json: envelope, got %q", detail)
	}
	var body ingestDetail
	if err := json.Unmarshal([]byte(strings.TrimPrefix(detail, "json:")), &body); err != nil {
		t.Fatalf("decode detail %q: %v", detail, err)
	}
	return body
}

func TestIngestConfirmWritesOneAuditPerIngest(t *testing.T) {
	dir := t.TempDir()
	st, err := sqlite.Open(filepath.Join(dir, "ingest-audit.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	ctx := context.Background()
	if _, err := st.EnsureLocalUser(ctx); err != nil {
		t.Fatal(err)
	}
	svc := core.NewService(st)

	body := "build failed on the first attempt\n\nretrying with a clean cache fixed it."
	first, err := svc.IngestConfirm(ctx, core.IngestConfirmInput{
		Redacted: body, Filename: "build-log.md", Mode: core.ModeCorpus,
	})
	if err != nil {
		t.Fatal(err)
	}
	if first.SourceUID == "" || first.Unchanged {
		t.Fatalf("first ingest = %+v", first)
	}

	rows, total, err := st.ListAuditQuery(ctx, store.AuditQuery{
		Since: 1, Action: "write", TargetType: "source", Limit: 10,
	})
	if err != nil {
		t.Fatal(err)
	}
	if total != 1 || len(rows) != 1 {
		t.Fatalf("want exactly one ingest audit row, got %d/%d: %+v", total, len(rows), rows)
	}
	if rows[0].TargetUID != first.SourceUID {
		t.Fatalf("audit target_uid = %q, want %q", rows[0].TargetUID, first.SourceUID)
	}
	got := decodeIngestDetail(t, rows[0].Detail)
	wantHash := textnorm.Hash(body)
	if len(wantHash) > 8 {
		wantHash = wantHash[:8]
	}
	if got.V != 1 || got.Kind != "ingest" {
		t.Fatalf("envelope = %+v", got)
	}
	if got.Mode != core.ModeCorpus || got.Filename != "build-log.md" {
		t.Fatalf("mode/filename = %+v", got)
	}
	if got.Chunks != first.ChunkCount || got.Chunks == 0 {
		t.Fatalf("chunks = %d, want %d", got.Chunks, first.ChunkCount)
	}
	if got.Hash != wantHash {
		t.Fatalf("hash = %q, want %q", got.Hash, wantHash)
	}
	if got.Unchanged {
		t.Fatal("first ingest must not be unchanged")
	}

	// Re-dropping identical content reuses the source (unchanged=true) but is
	// still an event: exactly one more row, same source, no duplicate write.
	second, err := svc.IngestConfirm(ctx, core.IngestConfirmInput{
		Redacted: body, Filename: "build-log.md", Mode: core.ModeCorpus,
	})
	if err != nil {
		t.Fatal(err)
	}
	if !second.Unchanged || second.SourceUID != first.SourceUID {
		t.Fatalf("second ingest = %+v", second)
	}
	rows, total, err = st.ListAuditQuery(ctx, store.AuditQuery{
		Since: 1, Action: "write", TargetType: "source", Limit: 10,
	})
	if err != nil {
		t.Fatal(err)
	}
	if total != 2 || len(rows) != 2 {
		t.Fatalf("want two ingest audit rows, got %d/%d", total, len(rows))
	}
	// Newest first: the re-drop is rows[0].
	repeat := decodeIngestDetail(t, rows[0].Detail)
	if !repeat.Unchanged {
		t.Fatalf("repeat detail must say unchanged: %+v", repeat)
	}
	if repeat.Hash != got.Hash || repeat.Filename != got.Filename {
		t.Fatalf("repeat detail drifted: %+v vs %+v", repeat, got)
	}
}
