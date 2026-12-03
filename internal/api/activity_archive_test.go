package api_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/linyu19872008/rocky-mem/internal/api"
	"github.com/linyu19872008/rocky-mem/internal/core"
	"github.com/linyu19872008/rocky-mem/internal/store/sqlite"
)

type activityPayload struct {
	Items []struct {
		ID       int64  `json:"id"`
		Action   string `json:"action"`
		Target   string `json:"target_uid"`
		Detail   string `json:"detail"`
		TargetTy string `json:"target_type"`
	} `json:"items"`
	Total      int    `json:"total"`
	Truncated  bool   `json:"truncated"`
	NextCursor string `json:"next_cursor"`
}

func newAPITestServer(t *testing.T) (*httptest.Server, *sqlite.DB) {
	t.Helper()
	dir := t.TempDir()
	st, err := sqlite.Open(filepath.Join(dir, "api.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	if _, err := st.EnsureLocalUser(context.Background()); err != nil {
		t.Fatal(err)
	}
	h := (&api.Server{Svc: core.NewService(st), Token: "t"}).Handler()
	ts := httptest.NewServer(h)
	t.Cleanup(ts.Close)
	return ts, st
}

func doJSON(t *testing.T, method, url, body string, out any) int {
	t.Helper()
	var rd *strings.Reader
	if body == "" {
		rd = strings.NewReader("")
	} else {
		rd = strings.NewReader(body)
	}
	req, err := http.NewRequest(method, url, rd)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer t")
	req.Header.Set("Content-Type", "application/json")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if out != nil {
		if err := json.NewDecoder(res.Body).Decode(out); err != nil {
			t.Fatalf("decode %s %s: %v", method, url, err)
		}
	}
	return res.StatusCode
}

func TestActivityEndpointFiltersAndPaging(t *testing.T) {
	ts, _ := newAPITestServer(t)

	memURL := ts.URL + "/api/v1/remember"
	for _, body := range []string{
		`{"title":"pref one","body":"dark mode","mem_key":"theme","scope":"global","mem_type":"pref"}`,
		`{"title":"pref two","body":"light mode","mem_key":"theme2","scope":"global","mem_type":"pref"}`,
	} {
		var out map[string]any
		if code := doJSON(t, http.MethodPost, memURL, body, &out); code != http.StatusOK {
			t.Fatalf("remember status %d: %+v", code, out)
		}
	}

	var page1 activityPayload
	if code := doJSON(t, http.MethodGet, ts.URL+"/api/v1/activity?since=0&limit=1", "", &page1); code != http.StatusOK {
		t.Fatalf("activity status %d", code)
	}
	if page1.Total < 2 || len(page1.Items) != 1 || !page1.Truncated {
		t.Fatalf("page1 = %+v", page1)
	}
	if page1.NextCursor == "" {
		t.Fatal("truncated page must carry next_cursor")
	}

	var page2 activityPayload
	if code := doJSON(t, http.MethodGet, ts.URL+"/api/v1/activity?since=0&limit=1&cursor="+page1.NextCursor, "", &page2); code != http.StatusOK {
		t.Fatalf("page2 status %d", code)
	}
	if page2.Total != page1.Total {
		t.Fatalf("total changed across pages: %d vs %d", page1.Total, page2.Total)
	}
	if len(page2.Items) != 1 || page2.Items[0].ID == page1.Items[0].ID {
		t.Fatalf("cursor returned the same row: %+v vs %+v", page1.Items[0], page2.Items[0])
	}

	var bad struct {
		Error struct {
			Code string `json:"code"`
		} `json:"error"`
	}
	if code := doJSON(t, http.MethodGet, ts.URL+"/api/v1/activity?since=0&cursor=oops", "", &bad); code != http.StatusBadRequest {
		t.Fatalf("bad cursor status %d", code)
	}
	if bad.Error.Code != "ERR_INVALID_REQUEST" {
		t.Fatalf("bad cursor code %q", bad.Error.Code)
	}

	var writes activityPayload
	if code := doJSON(t, http.MethodGet, ts.URL+"/api/v1/activity?since=0&action=write", "", &writes); code != http.StatusOK {
		t.Fatalf("action filter status %d", code)
	}
	if writes.Total < 2 || len(writes.Items) == 0 {
		t.Fatalf("action filter = %+v", writes)
	}
	for _, it := range writes.Items {
		if it.Action != "write" {
			t.Fatalf("action filter leaked %q", it.Action)
		}
	}

	var miss activityPayload
	if code := doJSON(t, http.MethodGet, ts.URL+"/api/v1/activity?since=0&q=nothing-matches-this", "", &miss); code != http.StatusOK {
		t.Fatalf("q filter status %d", code)
	}
	if miss.Total != 0 {
		t.Fatalf("q filter total = %d", miss.Total)
	}
}

func TestArchiveEndpointWritesAudit(t *testing.T) {
	ts, _ := newAPITestServer(t)

	var mem struct {
		UID string `json:"uid"`
	}
	if code := doJSON(t, http.MethodPost, ts.URL+"/api/v1/remember",
		`{"title":"old pref","body":"use npm","mem_key":"legacy","scope":"global","mem_type":"pref"}`, &mem); code != http.StatusOK {
		t.Fatalf("remember status %d", code)
	}
	if mem.UID == "" {
		t.Fatal("remember returned no uid")
	}

	var out struct {
		UID    string `json:"uid"`
		Kind   string `json:"kind"`
		Status string `json:"status"`
	}
	if code := doJSON(t, http.MethodPost, ts.URL+"/api/v1/archive",
		`{"uid":"`+mem.UID+`","reason":"stale"}`, &out); code != http.StatusOK {
		t.Fatalf("archive status %d: %+v", code, out)
	}
	if out.UID != mem.UID || out.Kind != "memory" || out.Status != "archived" {
		t.Fatalf("archive response = %+v", out)
	}

	var audit activityPayload
	url := ts.URL + "/api/v1/activity?since=0&action=archive&target_uid=" + mem.UID
	if code := doJSON(t, http.MethodGet, url, "", &audit); code != http.StatusOK {
		t.Fatalf("audit status %d", code)
	}
	if audit.Total != 1 || len(audit.Items) != 1 {
		t.Fatalf("archive audit = %+v", audit)
	}
	if !strings.HasPrefix(audit.Items[0].Detail, "json:") ||
		!strings.Contains(audit.Items[0].Detail, `"kind":"archive"`) ||
		!strings.Contains(audit.Items[0].Detail, `"reason":"stale"`) {
		t.Fatalf("archive detail = %q", audit.Items[0].Detail)
	}
	if audit.Items[0].TargetTy != "memory" {
		t.Fatalf("target_type = %q", audit.Items[0].TargetTy)
	}

	var bad struct {
		Error struct {
			Code string `json:"code"`
		} `json:"error"`
	}
	if code := doJSON(t, http.MethodPost, ts.URL+"/api/v1/archive", `{"uid":""}`, &bad); code != http.StatusBadRequest {
		t.Fatalf("empty uid status %d", code)
	}
	if bad.Error.Code != "ERR_FIELD_REQUIRED" {
		t.Fatalf("empty uid code %q", bad.Error.Code)
	}
}

func TestDoctorPublishesArchiveFeature(t *testing.T) {
	ts, _ := newAPITestServer(t)
	var doc struct {
		Features []string `json:"features"`
	}
	if code := doJSON(t, http.MethodGet, ts.URL+"/api/v1/doctor", "", &doc); code != http.StatusOK {
		t.Fatalf("doctor status %d", code)
	}
	for _, f := range doc.Features {
		if f == "archive" {
			return
		}
	}
	t.Fatalf("archive missing from features: %+v", doc.Features)
}
