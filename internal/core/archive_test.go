package core_test

import (
	"context"
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"

	"github.com/linyu19872008/rocky-mem/internal/core"
	"github.com/linyu19872008/rocky-mem/internal/errs"
	"github.com/linyu19872008/rocky-mem/internal/store"
	"github.com/linyu19872008/rocky-mem/internal/store/sqlite"
)

func newArchiveService(t *testing.T) (*core.Service, *sqlite.DB, context.Context) {
	t.Helper()
	dir := t.TempDir()
	st, err := sqlite.Open(filepath.Join(dir, "archive.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	ctx := store.WithCaller(context.Background(), store.Caller{Agent: "web", SessionID: "s-archive"})
	if _, err := st.EnsureLocalUser(ctx); err != nil {
		t.Fatal(err)
	}
	return core.NewService(st), st, ctx
}

func TestArchiveExperienceAndMemory(t *testing.T) {
	svc, st, ctx := newArchiveService(t)

	mem, err := svc.Remember(ctx, core.RememberInput{
		Title: "package manager", Body: "Use pnpm. Never npm.", MemKey: "pkg", MemType: "pref",
	})
	if err != nil {
		t.Fatal(err)
	}
	exp, err := svc.Record(ctx, core.RecordInput{
		Title: "ConfigMap lag", ExpType: "pitfall", Symptom: "config reverts",
		Fix: "checksum annotation", AppliesWhen: "k8s file mount", Outcome: "success",
		Confidence: 0.8, Scope: "global",
		Evidence: []core.EvidenceIn{{Type: "quote", Text: "annotation fixed it"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	if exp.Trust != "active" {
		if _, err := svc.ReviewApprove(ctx, exp.UID); err != nil {
			t.Fatal(err)
		}
	}

	// Both objects are indexed before archiving, otherwise "doc deleted" below
	// would prove nothing.
	before, err := st.Doctor(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if before.MemoryDocCount == 0 || before.ExpDocCount == 0 {
		t.Fatalf("fixtures not indexed: %+v", before)
	}

	gotExp, err := svc.Archive(ctx, core.ArchiveInput{UID: exp.UID, Reason: "证据不足"})
	if err != nil {
		t.Fatal(err)
	}
	if gotExp.Kind != "experience" || gotExp.Status != "archived" || gotExp.UID != exp.UID {
		t.Fatalf("archive experience = %+v", gotExp)
	}
	stored, err := st.GetExperienceByUID(ctx, exp.UID)
	if err != nil {
		t.Fatal(err)
	}
	if stored.Trust != "archived" {
		t.Fatalf("trust = %s, want archived", stored.Trust)
	}

	gotMem, err := svc.Archive(ctx, core.ArchiveInput{UID: mem.UID})
	if err != nil {
		t.Fatal(err)
	}
	if gotMem.Kind != "memory" || gotMem.Status != "archived" {
		t.Fatalf("archive memory = %+v", gotMem)
	}
	storedMem, err := st.GetMemoryByUID(ctx, mem.UID)
	if err != nil {
		t.Fatal(err)
	}
	if storedMem.Status != "archived" {
		t.Fatalf("memory status = %s, want archived", storedMem.Status)
	}
	// Archiving must not rewrite the memory body or bump rev: that is supersede.
	if storedMem.BodyMD != "Use pnpm. Never npm." || storedMem.Rev != mem.Rev {
		t.Fatalf("body/rev changed: %+v", storedMem)
	}

	after, err := st.Doctor(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if after.MemoryDocCount != 0 || after.ExpDocCount != 0 {
		t.Fatalf("search docs survived archive: mem=%d exp=%d", after.MemoryDocCount, after.ExpDocCount)
	}

	events, eventTotal, err := st.ListAuditQuery(ctx, store.AuditQuery{Since: 1, Action: "archive", Limit: 100})
	if err != nil {
		t.Fatal(err)
	}
	if len(events) != 2 || eventTotal != 2 {
		t.Fatalf("archive audit rows = %d, want 2: %+v", len(events), events)
	}
	seenKinds := map[string]bool{}
	for _, ev := range events {
		if !strings.HasPrefix(ev.Detail, "json:") {
			t.Fatalf("detail must be a json: envelope, got %q", ev.Detail)
		}
		var body struct {
			V      int    `json:"v"`
			Kind   string `json:"kind"`
			From   string `json:"from"`
			To     string `json:"to"`
			Reason string `json:"reason"`
		}
		if err := json.Unmarshal([]byte(strings.TrimPrefix(ev.Detail, "json:")), &body); err != nil {
			t.Fatalf("decode detail %q: %v", ev.Detail, err)
		}
		if body.V != 1 || body.Kind != "archive" || body.To != "archived" {
			t.Fatalf("envelope = %+v", body)
		}
		if body.From == "" || body.From == "archived" {
			t.Fatalf("from should be the previous state, got %q", body.From)
		}
		if ev.TargetUID != exp.UID && ev.TargetUID != mem.UID {
			t.Fatalf("target_uid = %q", ev.TargetUID)
		}
		seenKinds[ev.TargetType] = true
	}
	if !seenKinds["experience"] || !seenKinds["memory"] {
		t.Fatalf("target_type coverage = %+v", seenKinds)
	}

	// Idempotent: second archive still succeeds and still records one row with
	// from=archived, so the trail shows the no-op instead of hiding it.
	again, err := svc.Archive(ctx, core.ArchiveInput{UID: exp.UID, Reason: "again"})
	if err != nil {
		t.Fatal(err)
	}
	if again.Status != "archived" {
		t.Fatalf("second archive = %+v", again)
	}
	events2, total2, err := st.ListAuditQuery(ctx, store.AuditQuery{Since: 1, Action: "archive", TargetUID: exp.UID, Limit: 100})
	if err != nil {
		t.Fatal(err)
	}
	if len(events2) != 2 || total2 != 2 {
		t.Fatalf("experience archive rows = %d/%d, want 2", len(events2), total2)
	}
	// Newest first: the repeat is events2[0].
	if !strings.Contains(events2[0].Detail, `"from":"archived"`) {
		t.Fatalf("repeat archive from must be archived: %s", events2[0].Detail)
	}
}

func TestArchiveErrors(t *testing.T) {
	svc, _, ctx := newArchiveService(t)

	if _, err := svc.Archive(ctx, core.ArchiveInput{}); err == nil {
		t.Fatal("empty uid must fail")
	} else if e := errs.As(err); e.Code != errs.FieldRequired {
		t.Fatalf("empty uid code = %s", e.Code)
	}
	if _, err := svc.Archive(ctx, core.ArchiveInput{UID: "x_123"}); err == nil {
		t.Fatal("unknown uid prefix must fail")
	} else if e := errs.As(err); e.Code != errs.FieldInvalid {
		t.Fatalf("prefix code = %s", e.Code)
	}
	if _, err := svc.Archive(ctx, core.ArchiveInput{UID: "e_missing"}); err == nil {
		t.Fatal("missing experience must fail")
	} else if e := errs.As(err); e.Code != errs.NotFound {
		t.Fatalf("missing experience code = %s", e.Code)
	}
	if _, err := svc.Archive(ctx, core.ArchiveInput{UID: "m_missing"}); err == nil {
		t.Fatal("missing memory must fail")
	} else if e := errs.As(err); e.Code != errs.NotFound {
		t.Fatalf("missing memory code = %s", e.Code)
	}
}
