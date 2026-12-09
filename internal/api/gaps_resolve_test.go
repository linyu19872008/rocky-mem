package api_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/linyu19872008/rocky-mem/internal/auditdetail"
)

func TestGapsResolveEndpoint(t *testing.T) {
	ts, st := newAPITestServer(t)
	ctx := context.Background()
	if err := st.InsertAudit(ctx, "read", "pack", nil, "",
		auditdetail.Search("zero-q", auditdetail.Counts{Matched: 0}, 3)); err != nil {
		t.Fatal(err)
	}

	type gapItem struct {
		Query  string `json:"query"`
		Status string `json:"status"`
		Note   string `json:"note"`
	}
	type gapCounts struct {
		Open     int `json:"open"`
		Resolved int `json:"resolved"`
		Ignored  int `json:"ignored"`
	}
	var before struct {
		Items  []gapItem `json:"items"`
		Counts gapCounts `json:"counts"`
	}
	if code := doJSON(t, http.MethodGet, ts.URL+"/api/v1/gaps?since=0", "", &before); code != http.StatusOK {
		t.Fatalf("gaps status = %d", code)
	}
	if len(before.Items) != 1 || before.Items[0].Status != "open" {
		t.Fatalf("gaps = %+v", before.Items)
	}
	if before.Counts.Open != 1 || before.Counts.Resolved != 0 || before.Counts.Ignored != 0 {
		t.Fatalf("counts = %+v", before.Counts)
	}

	var ruled struct {
		Query  string `json:"query"`
		Action string `json:"action"`
		Status string `json:"status"`
	}
	if code := doJSON(t, http.MethodPost, ts.URL+"/api/v1/gaps/resolve",
		`{"query":"zero-q","action":"resolve","note":"covered"}`, nil); code != http.StatusBadRequest {
		t.Fatalf("resolve without uid status = %d, want 400", code)
	}
	if code := doJSON(t, http.MethodPost, ts.URL+"/api/v1/gaps/resolve",
		`{"query":"zero-q","action":"ignore","note":"tooling, not a lesson"}`, &ruled); code != http.StatusOK {
		t.Fatalf("resolve status = %d", code)
	}
	if ruled.Status != "ignored" {
		t.Fatalf("ruling = %+v", ruled)
	}

	var hidden struct {
		Items  []gapItem `json:"items"`
		Counts gapCounts `json:"counts"`
	}
	if code := doJSON(t, http.MethodGet, ts.URL+"/api/v1/gaps?since=0", "", &hidden); code != http.StatusOK {
		t.Fatalf("gaps status = %d", code)
	}
	if len(hidden.Items) != 0 {
		t.Fatalf("ignored gap still visible: %+v", hidden.Items)
	}
	if hidden.Counts.Ignored != 1 {
		t.Fatalf("hidden counts = %+v", hidden.Counts)
	}

	var all struct {
		Items  []gapItem `json:"items"`
		Counts gapCounts `json:"counts"`
	}
	if code := doJSON(t, http.MethodGet, ts.URL+"/api/v1/gaps?since=0&include_resolved=1", "", &all); code != http.StatusOK {
		t.Fatalf("gaps status = %d", code)
	}
	if len(all.Items) != 1 || all.Items[0].Status != "ignored" || all.Items[0].Note != "tooling, not a lesson" {
		t.Fatalf("all gaps = %+v", all.Items)
	}

	var ignoredOnly struct {
		Items  []gapItem `json:"items"`
		Counts gapCounts `json:"counts"`
	}
	if code := doJSON(t, http.MethodGet, ts.URL+"/api/v1/gaps?since=0&status=ignored", "", &ignoredOnly); code != http.StatusOK {
		t.Fatalf("status filter = %d", code)
	}
	if len(ignoredOnly.Items) != 1 || ignoredOnly.Items[0].Status != "ignored" {
		t.Fatalf("status filter items = %+v", ignoredOnly.Items)
	}

	if code := doJSON(t, http.MethodGet, ts.URL+"/api/v1/gaps?since=0&status=bogus", "", nil); code != http.StatusBadRequest {
		t.Fatalf("bad status = %d, want 400", code)
	}

	if code := doJSON(t, http.MethodPost, ts.URL+"/api/v1/gaps/resolve",
		`{"query":"zero-q","action":"bogus","note":"x"}`, nil); code != http.StatusBadRequest {
		t.Fatalf("bad action status = %d, want 400", code)
	}
}
