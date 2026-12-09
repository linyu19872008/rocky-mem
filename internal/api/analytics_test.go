package api_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"

	"github.com/linyu19872008/rocky-mem/internal/api"
	"github.com/linyu19872008/rocky-mem/internal/core"
	"github.com/linyu19872008/rocky-mem/internal/store/sqlite"
)

func TestAnalyticsEndpoint(t *testing.T) {
	st, err := sqlite.Open(filepath.Join(t.TempDir(), "analytics.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	ctx := context.Background()
	if _, err := st.EnsureLocalUser(ctx); err != nil {
		t.Fatal(err)
	}
	svc := &core.Service{Store: st}
	if _, err := svc.Remember(ctx, core.RememberInput{
		Title: "analytics endpoint", Body: "range scoped", Scope: "global",
	}); err != nil {
		t.Fatal(err)
	}
	token := "analytics-token"
	ts := httptest.NewServer((&api.Server{Svc: svc, Token: token}).Handler())
	defer ts.Close()

	now := time.Now().Unix()
	req, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/v1/analytics?from="+
		ite(now-3600)+"&to="+ite(now+1)+"&tz_offset=0", nil)
	req.Header.Set("Authorization", "Bearer "+token)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		t.Fatalf("status = %d", res.StatusCode)
	}
	var out struct {
		Schema  int `json:"schema"`
		Summary struct {
			ActiveMemory int `json:"active_memory"`
		} `json:"summary"`
		Series struct {
			Buckets []string `json:"buckets"`
		} `json:"series"`
	}
	if err := json.NewDecoder(res.Body).Decode(&out); err != nil {
		t.Fatal(err)
	}
	if out.Schema != 1 || out.Summary.ActiveMemory < 1 || len(out.Series.Buckets) == 0 {
		t.Fatalf("analytics response = %+v", out)
	}
}

func ite(n int64) string {
	return jsonNumber(n)
}

func jsonNumber(n int64) string {
	b, _ := json.Marshal(n)
	return string(b)
}
