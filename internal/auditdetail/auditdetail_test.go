package auditdetail_test

import (
	"strings"
	"testing"

	"github.com/linyu19872008/rocky-mem/internal/auditdetail"
)

func TestSearchRoundTrip(t *testing.T) {
	raw := auditdetail.Search("视频房 画布尺寸", auditdetail.Counts{
		Matched: 3, Returned: 2, Memories: 1, Experiences: 2, Chunks: 0, Truncated: true, Standing: 1, Omitted: 2,
	}, 2)
	if !strings.HasPrefix(raw, auditdetail.Prefix) {
		t.Fatalf("detail = %q, want json: prefix", raw)
	}
	d, ok := auditdetail.Parse(raw)
	if !ok {
		t.Fatalf("parse failed: %q", raw)
	}
	if d.Kind != auditdetail.KindSearch || d.Query != "视频房 画布尺寸" {
		t.Fatalf("kind/query = %q/%q", d.Kind, d.Query)
	}
	if !d.HasCounts || d.Matched != 3 || d.Returned != 2 || !d.Truncated {
		t.Fatalf("counts = %+v", d)
	}
	if d.Standing != 1 || d.Omitted != 2 {
		t.Fatalf("pack breakdown = %+v", d)
	}
	if d.Memories != 1 || d.Experiences != 2 || d.Chunks != 0 || d.Project != 2 {
		t.Fatalf("breakdown = %+v", d)
	}
	if d.IsMiss() {
		t.Fatal("search with matches must not be a miss")
	}
}

func TestSearchZeroHitIsMiss(t *testing.T) {
	raw := auditdetail.Search("no-such-topic", auditdetail.Counts{Matched: 0, Returned: 5}, 0)
	d, ok := auditdetail.Parse(raw)
	if !ok || !d.IsMiss() {
		t.Fatalf("parse/IsMiss = %v/%v (%q)", ok, d.IsMiss(), raw)
	}
	if d.Returned != 5 {
		t.Fatalf("returned = %d, want 5 (standing context still returned)", d.Returned)
	}
}

func TestContextRoundTrip(t *testing.T) {
	raw := auditdetail.Context(5, 2, 3, 7)
	d, ok := auditdetail.Parse(raw)
	if !ok {
		t.Fatalf("parse failed: %q", raw)
	}
	if d.Kind != auditdetail.KindContext || !d.HasCounts {
		t.Fatalf("detail = %+v", d)
	}
	if d.Returned != 5 || d.Memories != 2 || d.Experiences != 3 || d.Project != 7 {
		t.Fatalf("counts = %+v", d)
	}
	if d.IsMiss() {
		t.Fatal("context is never a search miss")
	}
}

func TestGapRoundTrip(t *testing.T) {
	raw := auditdetail.Gap("zero-q", "ignore", "tooling, not a lesson", "", 14)
	d, ok := auditdetail.Parse(raw)
	if !ok {
		t.Fatalf("parse failed: %q", raw)
	}
	if d.Kind != auditdetail.KindGap || d.Query != "zero-q" || d.Action != "ignore" || d.Note != "tooling, not a lesson" || d.Project != 14 {
		t.Fatalf("detail = %+v", d)
	}
	if d.IsMiss() {
		t.Fatal("gap ruling must not count as a search miss")
	}
}

func TestGapResolveCarriesCoveringUID(t *testing.T) {
	raw := auditdetail.Gap("zero-q", "resolve", "recorded e_cover", "e_cover", 3)
	d, ok := auditdetail.Parse(raw)
	if !ok || d.UID != "e_cover" || d.Action != "resolve" {
		t.Fatalf("detail = %+v (%q)", d, raw)
	}
}

func TestParseLegacy(t *testing.T) {
	cases := []struct {
		raw   string
		kind  string
		query string
		miss  bool
	}{
		{"mem_search:boom", auditdetail.KindSearch, "boom", false},
		{"search_miss:boom", auditdetail.KindSearch, "boom", true},
		{"mem_context", auditdetail.KindContext, "", false},
		{"mem_get", auditdetail.KindGet, "", false},
	}
	for _, tc := range cases {
		d, ok := auditdetail.Parse(tc.raw)
		if !ok {
			t.Fatalf("parse %q failed", tc.raw)
		}
		if d.Kind != tc.kind || d.Query != tc.query || d.IsMiss() != tc.miss {
			t.Fatalf("%q -> %+v", tc.raw, d)
		}
	}
	if _, ok := auditdetail.Parse("published"); ok {
		t.Fatal("unrelated detail must not parse as a read event")
	}
	if _, ok := auditdetail.Parse("json:not-json"); ok {
		t.Fatal("malformed json payload must not parse")
	}
}
