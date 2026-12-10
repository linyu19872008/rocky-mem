// Package api exposes the loopback HTTP /api/v1 surface used by serve and clients.
package api

import (
	"encoding/json"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/linyu19872008/rocky-mem/internal/auditdetail"
	"github.com/linyu19872008/rocky-mem/internal/config"
	"github.com/linyu19872008/rocky-mem/internal/core"
	"github.com/linyu19872008/rocky-mem/internal/errs"
	"github.com/linyu19872008/rocky-mem/internal/mcpserver"
	"github.com/linyu19872008/rocky-mem/internal/store"
	"github.com/linyu19872008/rocky-mem/internal/version"
	"github.com/linyu19872008/rocky-mem/internal/web"
)

// Server wraps core.Service with bearer-token auth.
type Server struct {
	Svc       *core.Service
	Token     string
	EnableWeb bool
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", s.auth(s.handleHealth))
	mux.HandleFunc("GET /api/v1/doctor", s.auth(s.handleDoctor))
	mux.HandleFunc("GET /api/v1/stats", s.auth(s.handleStats))
	mux.HandleFunc("GET /api/v1/analytics", s.auth(s.handleAnalytics))
	mux.HandleFunc("GET /api/v1/activity", s.auth(s.handleActivity))
	mux.HandleFunc("GET /api/v1/gaps", s.auth(s.handleGaps))
	mux.HandleFunc("POST /api/v1/gaps/resolve", s.auth(s.handleGapResolve))
	mux.HandleFunc("GET /api/v1/map", s.auth(s.handleMap))
	mux.HandleFunc("POST /api/v1/context", s.auth(s.handleContext))
	mux.HandleFunc("POST /api/v1/search", s.auth(s.handleSearch))
	mux.HandleFunc("POST /api/v1/browse", s.auth(s.handleBrowse))
	mux.HandleFunc("POST /api/v1/get", s.auth(s.handleGet))
	mux.HandleFunc("POST /api/v1/remember", s.auth(s.handleRemember))
	mux.HandleFunc("POST /api/v1/record", s.auth(s.handleRecord))
	mux.HandleFunc("POST /api/v1/feedback", s.auth(s.handleFeedback))
	mux.HandleFunc("POST /api/v1/rate", s.auth(s.handleRate))
	mux.HandleFunc("POST /api/v1/review/list", s.auth(s.handleReviewList))
	mux.HandleFunc("POST /api/v1/review/approve", s.auth(s.handleApprove))
	mux.HandleFunc("POST /api/v1/review/reject", s.auth(s.handleReject))
	mux.HandleFunc("POST /api/v1/review/resolve", s.auth(s.handleResolve))
	mux.HandleFunc("POST /api/v1/archive", s.auth(s.handleArchive))
	mux.HandleFunc("POST /api/v1/ingest/preview", s.auth(s.handleIngestPreview))
	mux.HandleFunc("POST /api/v1/ingest/confirm", s.auth(s.handleIngestConfirm))
	mux.HandleFunc("POST /api/v1/reindex", s.auth(s.handleReindex))
	mux.HandleFunc("POST /api/v1/purge", s.auth(s.handlePurge))
	mux.HandleFunc("POST /api/v1/export", s.auth(s.handleExport))
	mux.HandleFunc("POST /api/v1/backup", s.auth(s.handleBackup))

	// MCP over Streamable HTTP. Same bearer token as REST; stateless so any
	// number of agents can share one daemon without session affinity.
	mcpHandler := mcpserver.StreamableHandler(mcpserver.New(s.Svc, "http"))
	for _, pattern := range []string{
		"POST /mcp", "GET /mcp", "DELETE /mcp",
		"POST /mcp/", "GET /mcp/", "DELETE /mcp/",
	} {
		mux.Handle(pattern, s.auth(mcpHandler.ServeHTTP))
	}
	if s.EnableWeb {
		web.Mount(mux, s.Token)
	}
	return callerMiddleware(mux)
}

// callerMiddleware records the transport-level caller. MCP tool handlers
// override this with the clientInfo from the initialize handshake; REST clients
// that need attribution send X-Rocky-Agent / X-Rocky-Session.
func callerMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rawAgent := strings.TrimSpace(r.Header.Get("X-Rocky-Agent"))
		if rawAgent == "" {
			if strings.Contains(r.Header.Get("Accept"), "text/html") {
				rawAgent = "web"
			} else {
				rawAgent = "unknown"
			}
		}
		// Only the transport boundary may claim http. A missing header is
		// "unknown", not http: old stdio proxies and unidentified REST users
		// must not be mislabeled as direct HTTP clients.
		surface := strings.TrimSpace(r.Header.Get("X-Rocky-Surface"))
		if surface == "" {
			if rawAgent == "web" {
				surface = "web"
			} else {
				surface = "unknown"
			}
		}
		clientVersion := strings.TrimSpace(r.Header.Get("X-Rocky-Client-Version"))
		if clientVersion == "" && rawAgent == "web" {
			clientVersion = version.Version
		}
		c := store.Caller{
			Agent:         rawAgent,
			Surface:       surface,
			ClientVersion: clientVersion,
			SessionID:     strings.TrimSpace(r.Header.Get("X-Rocky-Session")),
			Tool:          strings.TrimSpace(r.Header.Get("X-Rocky-Tool")),
		}
		next.ServeHTTP(w, r.WithContext(store.WithCaller(r.Context(), c)))
	})
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleDoctor(w http.ResponseWriter, r *http.Request) {
	rep, err := s.Svc.Store.Doctor(r.Context())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, errs.As(err))
		return
	}
	writeJSON(w, http.StatusOK, doctorPayload(&rep))
}

func (s *Server) handleStats(w http.ResponseWriter, r *http.Request) {
	out, err := s.Svc.Stats(r.Context())
	if err != nil {
		writeErr(w, statusOf(err), errs.As(err))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleAnalytics(w http.ResponseWriter, r *http.Request) {
	now := time.Now().Unix()
	from := now - 30*24*60*60
	to := now
	if v := r.URL.Query().Get("from"); v != "" {
		if n, err := strconv.ParseInt(v, 10, 64); err == nil {
			from = n
		}
	}
	if v := r.URL.Query().Get("to"); v != "" {
		if n, err := strconv.ParseInt(v, 10, 64); err == nil {
			to = n
		}
	}
	tz := 0
	if v := r.URL.Query().Get("tz_offset"); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			tz = n
		}
	}
	out, err := s.Svc.Analytics(r.Context(), core.AnalyticsInput{
		From: from, To: to, Bucket: r.URL.Query().Get("bucket"), TZOffset: tz,
	})
	if err != nil {
		writeErr(w, statusOf(err), errs.As(err))
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleGaps(w http.ResponseWriter, r *http.Request) {
	var since int64
	if v := r.URL.Query().Get("since"); v != "" {
		since, _ = strconv.ParseInt(v, 10, 64)
	}
	limit := 50
	if v := r.URL.Query().Get("limit"); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			limit = n
		}
	}
	out, err := s.Svc.GapsQuery(r.Context(), core.GapsInput{
		Since:  since,
		Limit:  limit,
		Status: r.URL.Query().Get("status"),
		IncludeResolved: r.URL.Query().Get("include_resolved") == "1" ||
			strings.EqualFold(r.URL.Query().Get("include_resolved"), "true"),
	})
	if err != nil {
		writeErr(w, statusOf(err), errs.As(err))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleGapResolve(w http.ResponseWriter, r *http.Request) {
	var in core.GapResolveInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, http.StatusBadRequest, errs.New(errs.InvalidRequest, err.Error(), nil))
		return
	}
	out, err := s.Svc.GapResolve(r.Context(), in)
	if err != nil {
		writeErr(w, statusOf(err), errs.As(err))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleMap(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	in := core.MapInput{
		Kind:  q.Get("kind"),
		Trust: q.Get("trust"),
		Q:     q.Get("q"),
		Tag:   q.Get("tag"),
	}
	if v := q.Get("limit"); v != "" {
		in.Limit, _ = strconv.Atoi(v)
	}
	for _, p := range strings.Split(q.Get("projects"), ",") {
		if p = strings.TrimSpace(p); p != "" {
			if id, err := strconv.ParseInt(p, 10, 64); err == nil {
				in.Projects = append(in.Projects, id)
			}
		}
	}
	out, err := s.Svc.Map(r.Context(), in)
	if err != nil {
		writeErr(w, statusOf(err), errs.As(err))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

// activityItem is an audit row plus the decoded read-event fields. The extra
// fields are additive: clients that ignore them still get the raw row, and
// clients that use them do not have to re-parse detail strings.
type activityItem struct {
	store.AuditRow
	DetailKind      string `json:"detail_kind,omitempty"`
	DetailQuery     string `json:"detail_query,omitempty"`
	DetailMatched   *int   `json:"detail_matched,omitempty"`
	DetailReturned  *int   `json:"detail_returned,omitempty"`
	DetailStanding  *int   `json:"detail_standing,omitempty"`
	DetailOmitted   *int   `json:"detail_omitted,omitempty"`
	DetailTruncated *bool  `json:"detail_truncated,omitempty"`
	DetailAction    string `json:"detail_action,omitempty"`
	DetailNote      string `json:"detail_note,omitempty"`
}

type activityResponse struct {
	Items      []activityItem `json:"items"`
	Total      int            `json:"total"`
	Truncated  bool           `json:"truncated"`
	NextCursor string         `json:"next_cursor,omitempty"`
}

func (s *Server) handleActivity(w http.ResponseWriter, r *http.Request) {
	// Legacy params (since/limit) stay lenient: a malformed value was ignored
	// before and must keep being ignored, or an old client starts failing.
	var since int64
	if v := r.URL.Query().Get("since"); v != "" {
		since, _ = strconv.ParseInt(v, 10, 64)
	}
	var until int64
	if v := r.URL.Query().Get("until"); v != "" {
		until, _ = strconv.ParseInt(v, 10, 64)
	}
	limit := 200
	if v := r.URL.Query().Get("limit"); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			limit = n
		}
	}
	in := core.ActivityInput{
		Since: since, Until: until, Limit: limit,
		Action:     r.URL.Query().Get("action"),
		Agent:      r.URL.Query().Get("agent"),
		TargetType: r.URL.Query().Get("target_type"),
		TargetUID:  r.URL.Query().Get("target_uid"),
		Q:          r.URL.Query().Get("q"),
		Agents: func() []string {
			var agents []string
			for _, agent := range strings.Split(r.URL.Query().Get("agents"), ",") {
				if agent = strings.TrimSpace(agent); agent != "" {
					agents = append(agents, agent)
				}
			}
			return agents
		}(),
		Surfaces: func() []string {
			var surfaces []string
			for _, surface := range strings.Split(r.URL.Query().Get("surfaces"), ",") {
				if surface = strings.TrimSpace(surface); surface != "" {
					surfaces = append(surfaces, surface)
				}
			}
			return surfaces
		}(),
		ExcludeWebViews: r.URL.Query().Get("exclude_web_views") == "1" ||
			strings.EqualFold(r.URL.Query().Get("exclude_web_views"), "true"),
	}
	// A malformed cursor is a client bug with no safe default: guessing the
	// page boundary would silently return the wrong window.
	if v := r.URL.Query().Get("cursor"); v != "" {
		ts, id, err := core.ParseActivityCursor(v)
		if err != nil {
			writeErr(w, http.StatusBadRequest, errs.New(errs.InvalidRequest, err.Error(), map[string]any{"cursor": v}))
			return
		}
		in.BeforeTS, in.BeforeID = ts, id
	}
	out, err := s.Svc.ActivityQuery(r.Context(), in)
	if err != nil {
		writeErr(w, statusOf(err), errs.As(err))
		return
	}
	items := make([]activityItem, 0, len(out.Items))
	for _, row := range out.Items {
		item := activityItem{AuditRow: row}
		if d, ok := auditdetail.Parse(row.Detail); ok {
			item.DetailKind = d.Kind
			item.DetailQuery = d.Query
			item.DetailAction = d.Action
			item.DetailNote = d.Note
			if d.HasCounts {
				// matched only exists for searches; context rows report the
				// returned count so a client cannot read a false zero.
				if d.Kind == auditdetail.KindSearch {
					matched := d.Matched
					item.DetailMatched = &matched
				}
				returned := d.Returned
				item.DetailReturned = &returned
				if d.Kind == auditdetail.KindSearch {
					standing := d.Standing
					omitted := d.Omitted
					truncated := d.Truncated
					item.DetailStanding = &standing
					item.DetailOmitted = &omitted
					item.DetailTruncated = &truncated
				}
			}
		}
		items = append(items, item)
	}
	writeJSON(w, http.StatusOK, activityResponse{
		Items: items, Total: out.Total, Truncated: out.Truncated, NextCursor: out.NextCursor,
	})
}

func (s *Server) handleContext(w http.ResponseWriter, r *http.Request) {
	var in core.ContextInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, http.StatusBadRequest, errs.New(errs.InvalidRequest, err.Error(), nil))
		return
	}
	out, err := s.Svc.Context(r.Context(), in)
	if err != nil {
		writeErr(w, statusOf(err), errs.As(err))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleSearch(w http.ResponseWriter, r *http.Request) {
	var in core.SearchInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, http.StatusBadRequest, errs.New(errs.InvalidRequest, err.Error(), nil))
		return
	}
	out, err := s.Svc.Search(r.Context(), in)
	if err != nil {
		writeErr(w, statusOf(err), errs.As(err))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleBrowse(w http.ResponseWriter, r *http.Request) {
	var in core.BrowseInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		if err.Error() != "EOF" {
			writeErr(w, http.StatusBadRequest, errs.New(errs.InvalidRequest, err.Error(), nil))
			return
		}
	}
	out, err := s.Svc.Browse(r.Context(), in)
	if err != nil {
		writeErr(w, statusOf(err), errs.As(err))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleGet(w http.ResponseWriter, r *http.Request) {
	var in core.GetInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, http.StatusBadRequest, errs.New(errs.InvalidRequest, err.Error(), nil))
		return
	}
	out, err := s.Svc.Get(r.Context(), in)
	if err != nil {
		writeErr(w, statusOf(err), errs.As(err))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleRemember(w http.ResponseWriter, r *http.Request) {
	var in core.RememberInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, http.StatusBadRequest, errs.New(errs.InvalidRequest, err.Error(), nil))
		return
	}
	out, err := s.Svc.Remember(r.Context(), in)
	if err != nil {
		writeErr(w, statusOf(err), errs.As(err))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleRecord(w http.ResponseWriter, r *http.Request) {
	var in core.RecordInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, http.StatusBadRequest, errs.New(errs.InvalidRequest, err.Error(), nil))
		return
	}
	out, err := s.Svc.Record(r.Context(), in)
	if err != nil {
		writeErr(w, statusOf(err), errs.As(err))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleFeedback(w http.ResponseWriter, r *http.Request) {
	var in core.FeedbackInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, http.StatusBadRequest, errs.New(errs.InvalidRequest, err.Error(), nil))
		return
	}
	out, err := s.Svc.Feedback(r.Context(), in)
	if err != nil {
		writeErr(w, statusOf(err), errs.As(err))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleRate(w http.ResponseWriter, r *http.Request) {
	var in core.RateInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, http.StatusBadRequest, errs.New(errs.InvalidRequest, err.Error(), nil))
		return
	}
	out, err := s.Svc.Rate(r.Context(), in)
	if err != nil {
		writeErr(w, statusOf(err), errs.As(err))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleReviewList(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Trusts []string `json:"trusts"`
		Limit  int      `json:"limit"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		// Empty body is fine — defaults apply.
		if err.Error() != "EOF" {
			writeErr(w, http.StatusBadRequest, errs.New(errs.InvalidRequest, err.Error(), nil))
			return
		}
	}
	out, err := s.Svc.ReviewList(r.Context(), in.Trusts, in.Limit)
	if err != nil {
		writeErr(w, statusOf(err), errs.As(err))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleApprove(w http.ResponseWriter, r *http.Request) {
	var in struct {
		UID string `json:"uid"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, http.StatusBadRequest, errs.New(errs.InvalidRequest, err.Error(), nil))
		return
	}
	out, err := s.Svc.ReviewApprove(r.Context(), in.UID)
	if err != nil {
		writeErr(w, statusOf(err), errs.As(err))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleReject(w http.ResponseWriter, r *http.Request) {
	var in struct {
		UID    string `json:"uid"`
		Reason string `json:"reason"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, http.StatusBadRequest, errs.New(errs.InvalidRequest, err.Error(), nil))
		return
	}
	out, err := s.Svc.ReviewReject(r.Context(), in.UID, in.Reason)
	if err != nil {
		writeErr(w, statusOf(err), errs.As(err))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleResolve(w http.ResponseWriter, r *http.Request) {
	var in core.ReviewResolveInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, http.StatusBadRequest, errs.New(errs.InvalidRequest, err.Error(), nil))
		return
	}
	out, err := s.Svc.ReviewResolve(r.Context(), in)
	if err != nil {
		writeErr(w, statusOf(err), errs.As(err))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleArchive(w http.ResponseWriter, r *http.Request) {
	var in core.ArchiveInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, http.StatusBadRequest, errs.New(errs.InvalidRequest, err.Error(), nil))
		return
	}
	out, err := s.Svc.Archive(r.Context(), in)
	if err != nil {
		writeErr(w, statusOf(err), errs.As(err))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleIngestPreview(w http.ResponseWriter, r *http.Request) {
	var in core.IngestPreviewInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, http.StatusBadRequest, errs.New(errs.InvalidRequest, err.Error(), nil))
		return
	}
	out, err := s.Svc.IngestPreview(r.Context(), in)
	if err != nil {
		writeErr(w, statusOf(err), errs.As(err))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleIngestConfirm(w http.ResponseWriter, r *http.Request) {
	var in core.IngestConfirmInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, http.StatusBadRequest, errs.New(errs.InvalidRequest, err.Error(), nil))
		return
	}
	out, err := s.Svc.IngestConfirm(r.Context(), in)
	if err != nil {
		writeErr(w, statusOf(err), errs.As(err))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleReindex(w http.ResponseWriter, r *http.Request) {
	out, err := s.Svc.Reindex(r.Context())
	if err != nil {
		writeErr(w, statusOf(err), errs.As(err))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handlePurge(w http.ResponseWriter, r *http.Request) {
	var in core.PurgeInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, http.StatusBadRequest, errs.New(errs.InvalidRequest, err.Error(), nil))
		return
	}
	out, err := s.Svc.Purge(r.Context(), in)
	if err != nil {
		writeErr(w, statusOf(err), errs.As(err))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleExport(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Format string `json:"format"`
	}
	_ = json.NewDecoder(r.Body).Decode(&in)
	out, err := s.Svc.ExportL1(r.Context(), in.Format)
	if err != nil {
		writeErr(w, statusOf(err), errs.As(err))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleBackup(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Path   string `json:"path"`
		Dir    string `json:"dir"`
		Retain int    `json:"retain"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil && err.Error() != "EOF" {
		writeErr(w, http.StatusBadRequest, errs.New(errs.InvalidRequest, err.Error(), nil))
		return
	}
	var (
		out *core.BackupResult
		err error
	)
	if strings.TrimSpace(in.Path) != "" {
		out, err = s.Svc.Backup(r.Context(), in.Path)
	} else {
		dir := strings.TrimSpace(in.Dir)
		if dir == "" {
			home, herr := config.Home()
			if herr != nil {
				writeErr(w, http.StatusInternalServerError, errs.As(herr))
				return
			}
			dir = filepath.Join(home, "backups")
		}
		retain := in.Retain
		if retain == 0 {
			retain = 14
		}
		out, err = s.Svc.BackupWithRetain(r.Context(), dir, retain)
	}
	if err != nil {
		writeErr(w, statusOf(err), errs.As(err))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func writeErr(w http.ResponseWriter, code int, e *errs.E) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(map[string]any{"error": e})
}

func statusOf(err error) int {
	e := errs.As(err)
	switch e.Code {
	case errs.Unauthorized:
		return http.StatusUnauthorized
	case errs.Forbidden, errs.ScopeForbidden:
		return http.StatusForbidden
	case errs.NotFound:
		return http.StatusNotFound
	case errs.WriteConflict:
		return http.StatusConflict
	case errs.NotImplemented:
		return http.StatusNotImplemented
	case errs.InvalidRequest, errs.FieldRequired, errs.FieldInvalid, errs.EvidenceRequired, errs.PolicyRejected:
		return http.StatusBadRequest
	default:
		return http.StatusInternalServerError
	}
}
