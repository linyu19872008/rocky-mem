// Package auditdetail encodes and decodes the structured payload stored in
// audit.detail for read events.
//
// One read event is one tool call: mem_search writes exactly one row (zero-hit
// or not) and mem_context writes one row. The counts let the audit UI answer
// "how many entries did this call match and return" without joining the pack.
//
// The encoding is "<json:>{...}". Rows written before this format keep the
// older "mem_search:<query>" / "search_miss:<query>" / "mem_context" /
// "mem_get" forms; Parse understands both so gaps and adoption stay readable
// across the change.
package auditdetail

import (
	"encoding/json"
	"strings"
)

// Prefix marks a structured detail payload, matching the existing json: rows
// written for ingest, archive and review resolution.
const Prefix = "json:"

// Detail kinds.
const (
	KindSearch  = "search"
	KindContext = "context"
	KindGet     = "get"
	KindGap     = "gap"
)

// Counts is the hit accounting known at write time for one search call.
//
// Matched counts query hits before standing preferences are merged in and
// before the token budget trims the pack. Returned is what actually reached
// the agent. Keeping them apart is what makes "zero hit" honest: a call can
// match nothing and still return standing context.
type Counts struct {
	Matched     int
	Returned    int
	Memories    int
	Experiences int
	Chunks      int
	Truncated   bool
	Standing    int // final pack items from standing context, not query hits
	Omitted     int // items left out by the token budget
}

// Detail is the decoded form of audit.detail for one read event.
//
// Matched and Returned are only meaningful when HasCounts is true; legacy
// rows written before the v1 format do not carry counts.
type Detail struct {
	V           int
	Kind        string
	Query       string
	Matched     int
	Returned    int
	Memories    int
	Experiences int
	Chunks      int
	Truncated   bool
	Standing    int
	Omitted     int
	Project     int64
	HasCounts   bool
	LegacyMiss  bool
	Action      string
	Note        string
	UID         string
}

// IsMiss reports whether this event is a zero-hit search. A legacy
// search_miss: row is always a miss; a v1 search row is a miss only when the
// query matched nothing, even if standing context was still returned.
func (d Detail) IsMiss() bool {
	return d.Kind == KindSearch && (d.LegacyMiss || (d.HasCounts && d.Matched == 0))
}

// payload is the wire form. Pointers distinguish "counted zero" from "not
// recorded" so legacy rows and truncated packs stay unambiguous.
type payload struct {
	V           int    `json:"v"`
	Kind        string `json:"kind"`
	Query       string `json:"query,omitempty"`
	Matched     *int   `json:"matched,omitempty"`
	Returned    *int   `json:"returned,omitempty"`
	Memories    int    `json:"memories,omitempty"`
	Experiences int    `json:"experiences,omitempty"`
	Chunks      int    `json:"chunks,omitempty"`
	Truncated   bool   `json:"truncated,omitempty"`
	Standing    int    `json:"standing,omitempty"`
	Omitted     int    `json:"omitted,omitempty"`
	Project     int64  `json:"project,omitempty"`
	Action      string `json:"action,omitempty"`
	Note        string `json:"note,omitempty"`
	UID         string `json:"uid,omitempty"`
}

// Search renders the v1 detail for one mem_search call.
func Search(query string, c Counts, project int64) string {
	p := payload{
		V: 1, Kind: KindSearch, Query: query,
		Matched: &c.Matched, Returned: &c.Returned,
		Memories: c.Memories, Experiences: c.Experiences, Chunks: c.Chunks,
		Truncated: c.Truncated, Standing: c.Standing, Omitted: c.Omitted, Project: project,
	}
	return encode(p)
}

// Context renders the v1 detail for one mem_context call.
func Context(returned, memories, experiences int, project int64) string {
	p := payload{
		V: 1, Kind: KindContext, Returned: &returned,
		Memories: memories, Experiences: experiences, Project: project,
	}
	return encode(p)
}

// Gap renders the v1 detail for one gap ruling (resolve / ignore / reopen).
// Gaps themselves are search events; this row records a human decision about
// one query, so the inbox can stop re-reading historical misses as a backlog.
// uid is the experience that covers a resolved gap (empty for ignore/reopen).
func Gap(query, action, note, uid string, project int64) string {
	p := payload{
		V: 1, Kind: KindGap, Query: query, Action: action, Note: note, UID: uid, Project: project,
	}
	return encode(p)
}

func encode(p payload) string {
	b, err := json.Marshal(p)
	if err != nil {
		// The payload has no unmarshalable fields; keep the row readable rather
		// than losing the audit event if that ever changes.
		return Prefix + "{}"
	}
	return Prefix + string(b)
}

// Parse decodes a v1 payload or one of the legacy text forms.
func Parse(raw string) (Detail, bool) {
	value := strings.TrimSpace(raw)
	if value == "" {
		return Detail{}, false
	}
	if strings.HasPrefix(value, Prefix) {
		var p payload
		if err := json.Unmarshal([]byte(strings.TrimPrefix(value, Prefix)), &p); err != nil {
			return Detail{}, false
		}
		if p.Kind == "" {
			return Detail{}, false
		}
		d := Detail{
			V: p.V, Kind: p.Kind, Query: p.Query,
			Memories: p.Memories, Experiences: p.Experiences, Chunks: p.Chunks,
			Truncated: p.Truncated, Standing: p.Standing, Omitted: p.Omitted, Project: p.Project,
			Action: p.Action, Note: p.Note, UID: p.UID,
		}
		if p.Returned != nil {
			d.HasCounts = true
			d.Returned = *p.Returned
		}
		if p.Matched != nil {
			d.HasCounts = true
			d.Matched = *p.Matched
		}
		return d, true
	}
	switch {
	case strings.HasPrefix(value, "mem_search:"):
		return Detail{
			Kind:  KindSearch,
			Query: strings.TrimSpace(strings.TrimPrefix(value, "mem_search:")),
		}, true
	case strings.HasPrefix(value, "search_miss:"):
		return Detail{
			Kind:       KindSearch,
			Query:      strings.TrimSpace(strings.TrimPrefix(value, "search_miss:")),
			HasCounts:  true,
			LegacyMiss: true,
		}, true
	case value == "mem_context":
		return Detail{Kind: KindContext}, true
	case value == "mem_get":
		return Detail{Kind: KindGet}, true
	}
	return Detail{}, false
}
