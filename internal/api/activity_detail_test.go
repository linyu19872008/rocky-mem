package api_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/linyu19872008/rocky-mem/internal/auditdetail"
)

func TestActivityExposesDerivedDetailFields(t *testing.T) {
	ts, st := newAPITestServer(t)
	ctx := context.Background()

	if err := st.InsertAudit(ctx, "read", "pack", nil, "",
		auditdetail.Search("zebra-query", auditdetail.Counts{Matched: 2, Returned: 5, Standing: 3, Omitted: 1}, 2)); err != nil {
		t.Fatal(err)
	}
	if err := st.InsertAudit(ctx, "read", "pack", nil, "", "search_miss:legacy-query"); err != nil {
		t.Fatal(err)
	}
	if err := st.InsertAudit(ctx, "read", "pack", nil, "",
		auditdetail.Context(1, 1, 0, 2)); err != nil {
		t.Fatal(err)
	}

	var out struct {
		Items []struct {
			Detail          string `json:"detail"`
			DetailKind      string `json:"detail_kind"`
			DetailQuery     string `json:"detail_query"`
			DetailMatched   *int   `json:"detail_matched"`
			DetailReturned  *int   `json:"detail_returned"`
			DetailStanding  *int   `json:"detail_standing"`
			DetailOmitted   *int   `json:"detail_omitted"`
			DetailTruncated *bool  `json:"detail_truncated"`
		} `json:"items"`
	}
	if code := doJSON(t, http.MethodGet, ts.URL+"/api/v1/activity?since=0", "", &out); code != http.StatusOK {
		t.Fatalf("status = %d", code)
	}
	if len(out.Items) != 3 {
		t.Fatalf("items = %+v", out.Items)
	}

	byQuery := map[string]int{}
	for i, item := range out.Items {
		byQuery[item.DetailQuery] = i
	}
	idx, ok := byQuery["zebra-query"]
	if !ok {
		t.Fatalf("missing zebra-query: %+v", out.Items)
	}
	item := out.Items[idx]
	if item.DetailKind != "search" {
		t.Fatalf("kind = %q", item.DetailKind)
	}
	if item.DetailMatched == nil || *item.DetailMatched != 2 {
		t.Fatalf("matched = %v", item.DetailMatched)
	}
	if item.DetailReturned == nil || *item.DetailReturned != 5 {
		t.Fatalf("returned = %v", item.DetailReturned)
	}
	if item.DetailStanding == nil || *item.DetailStanding != 3 {
		t.Fatalf("standing = %v", item.DetailStanding)
	}
	if item.DetailOmitted == nil || *item.DetailOmitted != 1 {
		t.Fatalf("omitted = %v", item.DetailOmitted)
	}

	idx, ok = byQuery["legacy-query"]
	if !ok {
		t.Fatalf("missing legacy-query: %+v", out.Items)
	}
	legacy := out.Items[idx]
	if legacy.DetailKind != "search" || legacy.DetailMatched == nil || *legacy.DetailMatched != 0 {
		t.Fatalf("legacy = %+v", legacy)
	}

	for _, item := range out.Items {
		if item.DetailKind != "context" {
			continue
		}
		if item.DetailMatched != nil {
			t.Fatalf("context must not report matched: %+v", item)
		}
		if item.DetailReturned == nil || *item.DetailReturned != 1 {
			t.Fatalf("context returned = %v", item.DetailReturned)
		}
		return
	}
	t.Fatalf("context row missing: %+v", out.Items)
}
