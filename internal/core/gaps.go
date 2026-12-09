package core

import (
	"context"
	"sort"
	"strings"
	"time"

	"github.com/linyu19872008/rocky-mem/internal/auditdetail"
	"github.com/linyu19872008/rocky-mem/internal/errs"
)

// GapQuery is one search phrase that returned no memory or experience. It is
// the actionable side of observability: a zero-hit query is either a missing
// lesson or a wording the index cannot match.
//
// Status is the human ruling, not a derived guess: open | resolved | ignored.
// A miss after the ruling reopens it, so silencing a gap cannot hide new
// evidence.
type GapQuery struct {
	Query       string `json:"query"`
	Count       int    `json:"count"`
	LastSeen    int64  `json:"last_seen"`
	Project     int64  `json:"project,omitempty"`
	ProjectName string `json:"project_name,omitempty"`
	Status      string `json:"status"`
	Note        string `json:"note,omitempty"`
	ResolvedBy  string `json:"resolved_by,omitempty"`
}

type GapsResult struct {
	Since  int64      `json:"since"`
	Items  []GapQuery `json:"items"`
	Counts GapCounts  `json:"counts"`
}

// GapCounts is the full ruling breakdown, computed before status filtering so
// the inbox can show 5 open / 15 resolved / 4 ignored without a second call.
type GapCounts struct {
	Open     int `json:"open"`
	Resolved int `json:"resolved"`
	Ignored  int `json:"ignored"`
}

// GapsInput filters the gap surface. Zero values keep the legacy defaults
// (last 7 days, 50 items, open gaps only). Status takes precedence over
// IncludeResolved when both are set.
type GapsInput struct {
	Since           int64
	Limit           int
	IncludeResolved bool
	Status          string
}

// GapResolveInput is one human ruling on a zero-hit query.
type GapResolveInput struct {
	Query  string `json:"query"`
	Action string `json:"action"`
	Note   string `json:"note"`
	UID    string `json:"uid,omitempty"`
}

type GapResolveResult struct {
	Query  string `json:"query"`
	Action string `json:"action"`
	Status string `json:"status"`
	UID    string `json:"uid,omitempty"`
}

// Gaps groups zero-hit search events. A v1 search row is a gap when the query
// matched nothing (standing preferences are excluded from that count); legacy
// search_miss rows are still read so history stays visible.
func (s *Service) Gaps(ctx context.Context, since int64, limit int) (*GapsResult, error) {
	return s.GapsQuery(ctx, GapsInput{Since: since, Limit: limit})
}

// GapsQuery is Gaps with a ruling filter. Resolved/ignored gaps are hidden by
// default so the inbox shows a decision queue, not an audit log.
func (s *Service) GapsQuery(ctx context.Context, in GapsInput) (*GapsResult, error) {
	since := in.Since
	if since <= 0 {
		since = time.Now().Add(-7 * 24 * time.Hour).Unix()
	}
	limit := in.Limit
	if limit <= 0 {
		limit = 50
	}
	if limit > 500 {
		limit = 500
	}
	status := strings.ToLower(strings.TrimSpace(in.Status))
	switch status {
	case "", "open", "resolved", "ignored":
	default:
		return nil, errs.New(errs.FieldInvalid, "status must be open, resolved or ignored",
			map[string]any{"status": in.Status})
	}
	rows, err := s.Store.ListAudit(ctx, since, 10000)
	if err != nil {
		return nil, err
	}

	type ruling struct {
		action string
		note   string
		uid    string
		ts     int64
	}
	rulings := map[string]ruling{}
	for _, row := range rows {
		d, ok := auditdetail.Parse(row.Detail)
		if !ok || d.Kind != auditdetail.KindGap {
			continue
		}
		q := strings.TrimSpace(d.Query)
		if q == "" {
			continue
		}
		prev, exists := rulings[q]
		if !exists || row.TS >= prev.ts {
			rulings[q] = ruling{action: d.Action, note: d.Note, uid: d.UID, ts: row.TS}
		}
	}

	byQuery := map[string]*GapQuery{}
	for _, row := range rows {
		d, ok := auditdetail.Parse(row.Detail)
		if !ok || !d.IsMiss() {
			continue
		}
		q := strings.TrimSpace(d.Query)
		if q == "" {
			continue
		}
		g, ok := byQuery[q]
		if !ok {
			g = &GapQuery{Query: q, Status: "open"}
			byQuery[q] = g
		}
		g.Count++
		if row.TS > g.LastSeen {
			g.LastSeen = row.TS
		}
		if d.Project > 0 {
			g.Project = d.Project
		}
	}

	projectNames := map[int64]string{}
	all := make([]GapQuery, 0, len(byQuery))
	counts := GapCounts{}
	for _, g := range byQuery {
		if r, ok := rulings[g.Query]; ok && g.LastSeen <= r.ts {
			g.Note = r.note
			g.ResolvedBy = r.uid
			switch r.action {
			case "resolve":
				g.Status = "resolved"
			case "ignore":
				g.Status = "ignored"
			default:
				g.Status = "open"
			}
		}
		if g.Project > 0 {
			name, seen := projectNames[g.Project]
			if !seen {
				if p, err := s.Store.GetProject(ctx, g.Project); err == nil && p != nil {
					name = p.Name
				}
				projectNames[g.Project] = name
			}
			g.ProjectName = name
		}
		switch g.Status {
		case "resolved":
			counts.Resolved++
		case "ignored":
			counts.Ignored++
		default:
			counts.Open++
		}
		all = append(all, *g)
	}

	items := make([]GapQuery, 0, len(all))
	for _, g := range all {
		if status != "" {
			if g.Status != status {
				continue
			}
		} else if !in.IncludeResolved && g.Status != "open" {
			continue
		}
		items = append(items, g)
	}

	sort.Slice(items, func(i, j int) bool {
		if items[i].Count != items[j].Count {
			return items[i].Count > items[j].Count
		}
		return items[i].LastSeen > items[j].LastSeen
	})
	if len(items) > limit {
		items = items[:limit]
	}
	return &GapsResult{Since: since, Items: items, Counts: counts}, nil
}

// GapResolve records a ruling on a zero-hit query. Rulings are append-only
// audit rows: the gap itself stays as evidence, but the inbox stops surfacing
// it. resolve requires the covering experience UID; ignore/reopen do not.
func (s *Service) GapResolve(ctx context.Context, in GapResolveInput) (*GapResolveResult, error) {
	query := strings.TrimSpace(in.Query)
	if query == "" {
		return nil, errs.New(errs.FieldRequired, "query required", map[string]any{"field": "query"})
	}
	action := strings.ToLower(strings.TrimSpace(in.Action))
	switch action {
	case "resolve", "ignore", "reopen":
	default:
		return nil, errs.New(errs.FieldInvalid, "action must be resolve, ignore or reopen",
			map[string]any{"action": in.Action})
	}
	note := strings.TrimSpace(in.Note)
	if note == "" {
		return nil, errs.New(errs.FieldRequired, "note is required: a ruling without a reason is a guess",
			map[string]any{"field": "note"})
	}
	uid := strings.TrimSpace(in.UID)
	if action == "resolve" {
		if uid == "" {
			return nil, errs.New(errs.FieldRequired,
				"uid required: a resolved gap needs the experience that covers it",
				map[string]any{"field": "uid"})
		}
		covering, err := s.Store.GetExperienceByUID(ctx, uid)
		if err != nil {
			return nil, err
		}
		if covering == nil {
			return nil, errs.New(errs.NotFound, "covering experience not found", map[string]any{"uid": uid})
		}
		if covering.Trust == "archived" || covering.Trust == "falsified" {
			return nil, errs.New(errs.FieldInvalid,
				"covering experience is archived or falsified", map[string]any{"uid": uid, "trust": covering.Trust})
		}
	}
	_ = s.Store.InsertAudit(ctx, "write", "gap", nil, "", auditdetail.Gap(query, action, note, uid, 0))

	status := "open"
	switch action {
	case "resolve":
		status = "resolved"
	case "ignore":
		status = "ignored"
	}
	return &GapResolveResult{Query: query, Action: action, Status: status, UID: uid}, nil
}
