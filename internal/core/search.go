package core

import (
	"context"
	"fmt"
	"math"
	"slices"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/linyu19872008/rocky-mem/internal/auditdetail"
	"github.com/linyu19872008/rocky-mem/internal/errs"
	"github.com/linyu19872008/rocky-mem/internal/store"
	"github.com/linyu19872008/rocky-mem/internal/uid"
)

// ContextInput matches mem_context.
type ContextInput struct {
	Cwd          string `json:"cwd,omitempty"`
	TaskHint     string `json:"task_hint,omitempty"`
	BudgetTokens int    `json:"budget_tokens,omitempty"`
}

// SearchInput matches mem_search.
type SearchInput struct {
	Query           string   `json:"query"`
	Cwd             string   `json:"cwd,omitempty"`
	Scope           string   `json:"scope,omitempty"`
	Kinds           []string `json:"kinds,omitempty"`
	Lang            string   `json:"lang,omitempty"`
	IncludeProposed bool     `json:"include_proposed"`
	BudgetTokens    int      `json:"budget_tokens,omitempty"`
	Limit           int      `json:"limit,omitempty"`
}

// HitSummary is a card-friendly search hit (UI), ordered like UIDs.
type HitSummary struct {
	UID          string  `json:"uid"`
	Kind         string  `json:"kind"`
	Title        string  `json:"title"`
	Trust        string  `json:"trust,omitempty"`
	AppliesWhen  string  `json:"applies_when,omitempty"`
	InvalidWhen  string  `json:"invalid_when,omitempty"`
	RatingAvg    float64 `json:"rating_avg,omitempty"`
	RatingCount  int     `json:"rating_count,omitempty"`
	RatingSmooth float64 `json:"rating_smoothed,omitempty"`
	Preview      string  `json:"preview,omitempty"`
}

// PackResult is a budgeted context pack.
type PackResult struct {
	Pack          string         `json:"pack"`
	Sections      []SectionCount `json:"sections,omitempty"`
	UIDs          []string       `json:"uids"`
	Hits          []HitSummary   `json:"hits,omitempty"`
	Truncated     bool           `json:"truncated"`
	Omitted       int            `json:"omitted,omitempty"`
	ScopeResolved *ScopeResolved `json:"scope_resolved,omitempty"`
	Notice        *string        `json:"notice,omitempty"`
	RequestID     string         `json:"request_id,omitempty"`
}

// SectionCount summarises pack sections.
type SectionCount struct {
	Name  string `json:"name"`
	Count int    `json:"count"`
}

// Corpus caps: background material must never crowd out lessons.
const (
	chunkCandidatesDefault  = 2
	chunkPerSourceDefault   = 1
	chunkCandidatesExplicit = 5
	chunkPerSourceExplicit  = 2
	chunkExcerptRunes       = 200
)

// Context returns standing preferences for a working directory.
func (s *Service) Context(ctx context.Context, in ContextInput) (*PackResult, error) {
	if in.BudgetTokens <= 0 {
		in.BudgetTokens = 600
	}
	_, resolved, err := s.resolveProject(ctx, in.Cwd)
	if err != nil && in.Cwd != "" {
		n := "degraded:project_unresolved"
		resolved = &ScopeResolved{Scope: "global"}
		mems, _ := s.Store.ListActiveMemory(ctx, readScopes(resolved), 20)
		pack, uids, trunc, omitted := assemblePreferences(mems, nil, in.BudgetTokens)
		_ = s.Store.InsertAudit(ctx, "read", "pack", nil, "",
			auditdetail.Context(len(uids), len(mems), 0, resolved.ProjectID))
		return &PackResult{
			Pack: pack, UIDs: uids, Truncated: trunc, Omitted: omitted,
			ScopeResolved: resolved, Notice: &n, RequestID: uid.Request(),
			Sections: []SectionCount{{Name: "preferences", Count: len(uids)}},
		}, nil
	}
	mems, err := s.Store.ListActiveMemory(ctx, readScopes(resolved), 20)
	if err != nil {
		return nil, err
	}
	// Always give the agent a project-level brief. A preference-only pack is
	// cheap but useless: it does not tell the agent what this project has
	// already learned. The task hint only improves the ordering.
	var exps []store.Experience
	if strings.TrimSpace(in.TaskHint) != "" {
		cands, _ := s.Store.SearchCandidates(ctx, in.TaskHint, "experience", 20)
		ids := ownerIDs(cands, "experience")
		got, _ := s.Store.ListExperiencesByIDs(ctx, ids)
		exps = rerankExperiences(got, in.TaskHint, resolved, true)
	}
	brief := s.projectBrief(ctx, resolved, 3)
	if len(exps) == 0 {
		exps = brief
	} else {
		exps = mergeExperiences(exps, brief)
	}
	if len(exps) > 3 {
		exps = exps[:3]
	}

	pack, uids, trunc, omitted := assemblePreferences(mems, exps, in.BudgetTokens)
	pack = strings.TrimSpace(pack)
	if len(exps) == 0 {
		pack += "\n\n## Next\n- No project experience yet. Record build/test/run facts with mem_record; it is searchable immediately.\n"
	} else {
		pack += "\n\n## Next\n- If you applied an experience from this pack, call mem_rate with a 0.0-10.0 score before finishing.\n- Before finishing a non-trivial task, call mem_record without asking; provisional entries are searchable immediately.\n"
	}
	_ = s.Store.InsertAudit(ctx, "read", "pack", nil, "",
		auditdetail.Context(len(uids), len(mems), len(exps), resolved.ProjectID))
	var notice *string
	if len(exps) == 0 {
		n := "no project experience yet; record build/test/run facts with mem_record"
		notice = &n
	}
	return &PackResult{
		Pack: pack, UIDs: uids, Truncated: trunc, Omitted: omitted,
		ScopeResolved: resolved, Notice: notice, RequestID: uid.Request(),
		Sections: sectionCounts(pack),
	}, nil
}

// Search returns a sectioned context pack.
func (s *Service) Search(ctx context.Context, in SearchInput) (*PackResult, error) {
	if strings.TrimSpace(in.Query) == "" {
		return nil, fmt.Errorf("query required")
	}
	if in.BudgetTokens <= 0 {
		in.BudgetTokens = 1800
	}
	if in.Limit <= 0 {
		in.Limit = 5
	}
	in.IncludeProposed = true // default per contract

	_, resolved, _ := s.resolveProject(ctx, in.Cwd)
	if resolved == nil {
		resolved = &ScopeResolved{Scope: "global"}
	}

	kinds := in.Kinds
	if len(kinds) == 0 {
		// Corpus is included by default but capped hard (see maxChunks below):
		// an agent should not have to know to ask for background material.
		kinds = []string{"memory", "experience", "chunk"}
	}

	expanded := []struct {
		Query  string
		Weight float64
	}{{Query: in.Query, Weight: 1.0}}
	if s.Terms != nil {
		expanded = nil
		for _, e := range s.Terms.Expand(in.Query) {
			expanded = append(expanded, struct {
				Query  string
				Weight float64
			}{e.Query, e.Weight})
		}
	}
	// Long natural-language queries should not be an implicit AND. FTS/trigram
	// can require every token to match. A single OR query over the terms is the
	// fallback; doing one query per token was measured at ~4s.
	tokens := searchTokenQueries(in.Query)

	var mems []store.Memory
	var exps []store.Experience
	var chunks []store.Chunk
	candByKind := map[string][]store.Candidate{}

	// Corpus entries are background material: they must never crowd out
	// lessons, so they are capped tighter unless the caller asked for them.
	maxChunks, maxPerSource := chunkCandidatesDefault, chunkPerSourceDefault
	if slices.Contains(in.Kinds, "chunk") {
		maxChunks, maxPerSource = chunkCandidatesExplicit, chunkPerSourceExplicit
	}

	for _, k := range kinds {
		switch k {
		case "source":
			// Sources are containers; only their chunks are indexed.
			return nil, errs.New(errs.NotImplemented, "search kind not available yet", map[string]any{
				"feature": "kinds:" + k,
			})
		case "chunk":
		case "memory", "experience":
			// ok
		default:
			return nil, errs.New(errs.FieldInvalid, "unknown search kind", map[string]any{"kind": k})
		}
		merged := map[int64]float64{}
		for _, eq := range expanded {
			cands, err := s.Store.SearchCandidates(ctx, eq.Query, k, 50)
			if err != nil {
				continue
			}
			for _, c := range cands {
				sc := c.Score * eq.Weight
				if prev, ok := merged[c.OwnerID]; !ok || sc > prev {
					merged[c.OwnerID] = sc
				}
			}
		}
		if len(tokens) > 1 {
			if cands, err := s.Store.SearchCandidatesAny(ctx, tokens, k, 50); err == nil {
				for _, c := range cands {
					sc := c.Score * 0.35
					if prev, ok := merged[c.OwnerID]; !ok || sc > prev {
						merged[c.OwnerID] = sc
					}
				}
			}
		}
		var list []store.Candidate
		for id, sc := range merged {
			list = append(list, store.Candidate{Kind: k, OwnerID: id, Score: sc})
		}
		sort.Slice(list, func(i, j int) bool { return list[i].Score > list[j].Score })
		if len(list) > 50 {
			list = list[:50]
		}
		candByKind[k] = list
	}

	for _, k := range kinds {
		cands := candByKind[k]
		switch k {
		case "memory":
			ids := ownerIDs(cands, "memory")
			got, _ := s.Store.ListMemoriesByIDs(ctx, ids)
			mems = append(mems, filterMemScope(got, readScopes(resolved))...)
		case "experience":
			ids := ownerIDs(cands, "experience")
			got, _ := s.Store.ListExperiencesByIDs(ctx, ids)
			exps = append(exps, rerankExperiences(got, in.Query, resolved, in.IncludeProposed)...)
		case "chunk":
			chunks = append(chunks, s.hydrateChunks(ctx, cands, maxChunks, maxPerSource)...)
		}
	}

	// Also pull standing prefs even if FTS missed them. Capture the query
	// matches first: a zero-hit search must stay a miss even when standing
	// preferences still fill the pack.
	matchedMemories := len(mems)
	matchedUIDs := make(map[string]bool, len(mems))
	for _, m := range mems {
		matchedUIDs[m.UID] = true
	}
	standing, _ := s.Store.ListActiveMemory(ctx, readScopes(resolved), 10)
	standingUIDs := make(map[string]bool, len(standing))
	for _, m := range standing {
		standingUIDs[m.UID] = true
	}
	mems = mergeMemories(standing, mems)

	exps = clusterByGroup(exps)
	if len(exps) > in.Limit {
		exps = exps[:in.Limit]
	}
	matched := matchedMemories + len(exps) + len(chunks)
	for _, e := range exps {
		matchedUIDs[e.UID] = true
	}
	for _, c := range chunks {
		matchedUIDs[c.UID] = true
	}

	sources := s.sourcesFor(ctx, chunks)
	pack, uids, truncated, omitted := assemblePack(mems, exps, chunks, sources, in.BudgetTokens)
	packed := make(map[string]bool, len(uids))
	for _, uid := range uids {
		packed[uid] = true
	}
	standingIncluded := 0
	for _, m := range standing {
		if packed[m.UID] && !matchedUIDs[m.UID] {
			standingIncluded++
		}
	}
	for _, m := range mems {
		_ = s.Store.BumpUse(ctx, "memory", m.ID, time.Now().Unix())
	}
	for _, e := range exps {
		_ = s.Store.BumpUse(ctx, "experience", e.ID, time.Now().Unix())
	}
	for _, c := range chunks {
		_ = s.Store.BumpUse(ctx, "chunk", c.ID, time.Now().Unix())
	}
	// One call, one audit row: zero-hit is a field on the search event, not a
	// second event. matched/returned let the UI report hit counts without
	// re-parsing the pack.
	_ = s.Store.InsertAudit(ctx, "read", "pack", nil, "",
		auditdetail.Search(in.Query, auditdetail.Counts{
			Matched:     matched,
			Returned:    len(uids),
			Memories:    matchedMemories,
			Experiences: len(exps),
			Chunks:      len(chunks),
			Truncated:   truncated,
			Standing:    standingIncluded,
			Omitted:     omitted,
		}, resolved.ProjectID))

	var notice *string
	if len(uids) == 0 {
		n := "empty_store_or_no_match: use mem_record to add experience"
		notice = &n
	}
	return &PackResult{
		Pack: pack, UIDs: uids, Hits: buildHits(mems, exps, chunks, sources, uids),
		Truncated: truncated, Omitted: omitted,
		ScopeResolved: resolved, Notice: notice, RequestID: uid.Request(),
		Sections: sectionCounts(pack),
	}, nil
}

func buildHits(mems []store.Memory, exps []store.Experience, chunks []store.Chunk, sources map[int64]store.Source, uids []string) []HitSummary {
	byUID := map[string]HitSummary{}
	for _, m := range mems {
		byUID[m.UID] = HitSummary{
			UID: m.UID, Kind: "memory", Title: m.Title, Trust: m.Status,
			Preview: trunc(m.BodyMD, 160),
		}
	}
	for _, c := range chunks {
		src := sources[c.SourceID]
		title := src.Title
		if c.Heading != "" {
			title = title + " · " + c.Heading
		}
		byUID[c.UID] = HitSummary{
			UID: c.UID, Kind: "chunk", Title: title, Trust: src.Status,
			Preview: trunc(oneLine(c.Text), 160),
		}
	}
	for _, e := range exps {
		prev := e.Symptom
		if prev == "" {
			prev = e.FixMD
		}
		h := HitSummary{
			UID: e.UID, Kind: "experience", Title: e.Title, Trust: e.Trust,
			AppliesWhen: e.AppliesWhen, InvalidWhen: e.InvalidWhen,
			Preview: trunc(prev, 160),
		}
		if e.RatingCount > 0 {
			h.RatingAvg = ratingAvg(e)
			h.RatingCount = e.RatingCount
			h.RatingSmooth = ratingSmoothed(e)
		}
		byUID[e.UID] = h
	}
	out := make([]HitSummary, 0, len(uids))
	for _, id := range uids {
		if h, ok := byUID[id]; ok {
			out = append(out, h)
		}
	}
	return out
}

func ownerIDs(cands []store.Candidate, kind string) []int64 {
	var ids []int64
	seen := map[int64]struct{}{}
	for _, c := range cands {
		if c.Kind != kind {
			continue
		}
		if _, ok := seen[c.OwnerID]; ok {
			continue
		}
		seen[c.OwnerID] = struct{}{}
		ids = append(ids, c.OwnerID)
	}
	return ids
}

func filterVisible(exps []store.Experience, includeProposed bool) []store.Experience {
	var out []store.Experience
	for _, e := range exps {
		if e.Trust == "archived" || e.Trust == "falsified" {
			continue
		}
		if e.Trust == "proposed" && !includeProposed {
			continue
		}
		out = append(out, e)
	}
	return out
}

func filterMemScope(mems []store.Memory, scopes []store.ScopeFilter) []store.Memory {
	allow := map[string]struct{}{}
	for _, s := range scopes {
		allow[s.Scope+"|"+s.ScopeRef] = struct{}{}
	}
	var out []store.Memory
	for _, m := range mems {
		if m.Status != "active" {
			continue
		}
		if _, ok := allow[m.Scope+"|"+m.ScopeRef]; ok || m.Scope == "global" {
			out = append(out, m)
		}
	}
	return out
}

func mergeMemories(a, b []store.Memory) []store.Memory {
	seen := map[int64]struct{}{}
	var out []store.Memory
	for _, m := range append(a, b...) {
		if _, ok := seen[m.ID]; ok {
			continue
		}
		seen[m.ID] = struct{}{}
		out = append(out, m)
	}
	return out
}

func filterExpScope(exps []store.Experience, resolved *ScopeResolved) []store.Experience {
	var out []store.Experience
	for _, e := range exps {
		switch e.Scope {
		case "global", "session":
			out = append(out, e)
		case "project":
			if resolved != nil && e.ScopeRef == resolved.ScopeRef {
				out = append(out, e)
			}
		default:
			out = append(out, e)
		}
	}
	return out
}

func rerankExperiences(exps []store.Experience, query string, resolved *ScopeResolved, includeProposed bool) []store.Experience {
	exps = filterVisible(exps, includeProposed)
	exps = filterExpScope(exps, resolved)
	type scored struct {
		e store.Experience
		s float64
	}
	q := strings.ToLower(query)
	var list []scored
	for _, e := range exps {
		score := trustWeight(e.Trust)
		if resolved != nil && e.Scope == "project" && e.ScopeRef == resolved.ScopeRef {
			score += 0.55
		} else if e.Scope == "global" {
			score += 0.10
		}
		if strings.Contains(strings.ToLower(e.Title), q) {
			score += 0.40
		}
		if e.UseCount > 0 {
			score += math.Min(0.20, math.Log1p(float64(e.UseCount))*0.05)
		}
		if e.RatingCount > 0 {
			score += (ratingSmoothed(e) - 5) / 5 * 0.20
		}
		list = append(list, scored{e, score})
	}
	sort.Slice(list, func(i, j int) bool { return list[i].s > list[j].s })
	out := make([]store.Experience, len(list))
	for i, s := range list {
		out[i] = s.e
	}
	return out
}

func searchTokenQueries(query string) []string {
	seen := map[string]struct{}{strings.ToLower(strings.TrimSpace(query)): {}}
	out := make([]string, 0, 8)
	for _, token := range strings.Fields(query) {
		token = strings.Trim(token, "\"'()[]{}.,:;!?，。；：！？")
		if utf8.RuneCountInString(token) < 2 {
			continue
		}
		key := strings.ToLower(token)
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, token)
		if len(out) >= 3 {
			break
		}
	}
	return out
}

func mergeExperiences(a, b []store.Experience) []store.Experience {
	seen := map[int64]struct{}{}
	out := make([]store.Experience, 0, len(a)+len(b))
	for _, e := range append(a, b...) {
		if _, ok := seen[e.ID]; ok {
			continue
		}
		seen[e.ID] = struct{}{}
		out = append(out, e)
	}
	return out
}

func (s *Service) projectBrief(ctx context.Context, resolved *ScopeResolved, limit int) []store.Experience {
	if resolved == nil || resolved.Scope != "project" || limit <= 0 {
		return nil
	}
	rows, err := s.Store.ListExperiencesByTrust(ctx, []string{"active", "proposed"}, 200)
	if err != nil {
		return nil
	}
	out := make([]store.Experience, 0, len(rows))
	for _, e := range rows {
		if e.Scope == "project" && e.ScopeRef == resolved.ScopeRef {
			out = append(out, e)
		}
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].UseCount != out[j].UseCount {
			return out[i].UseCount > out[j].UseCount
		}
		if out[i].RatingCount > 0 || out[j].RatingCount > 0 {
			if ratingSmoothed(out[i]) != ratingSmoothed(out[j]) {
				return ratingSmoothed(out[i]) > ratingSmoothed(out[j])
			}
		}
		return out[i].TCreated > out[j].TCreated
	})
	// Always keep the newest lesson in the brief, then fill with the most-used
	// ones. A pure use_count sort hides today's lesson until it is used.
	var recent *store.Experience
	for i := range out {
		if recent == nil || out[i].TCreated > recent.TCreated {
			recent = &out[i]
		}
	}
	picked := make([]store.Experience, 0, limit)
	seen := map[int64]struct{}{}
	if recent != nil {
		picked = append(picked, *recent)
		seen[recent.ID] = struct{}{}
	}
	for _, e := range out {
		if len(picked) >= limit {
			break
		}
		if _, ok := seen[e.ID]; ok {
			continue
		}
		picked = append(picked, e)
		seen[e.ID] = struct{}{}
	}
	return picked
}

func assemblePreferences(mems []store.Memory, exps []store.Experience, budget int) (string, []string, bool, int) {
	return assemblePack(mems, exps, nil, nil, budget)
}

func assemblePack(mems []store.Memory, exps []store.Experience, chunks []store.Chunk, sources map[int64]store.Source, budget int) (string, []string, bool, int) {
	var prefs, applies, donot, bg []string
	var uids []string
	used := 0
	omitted := 0
	truncated := false

	add := func(section *[]string, block, id string) bool {
		t := approxTokens(block)
		if used+t > budget && used > 0 {
			omitted++
			truncated = true
			return false
		}
		*section = append(*section, block)
		uids = append(uids, id)
		used += t
		return true
	}

	for _, m := range mems {
		if !add(&prefs, fmtMemLine(m), m.UID) {
			break
		}
	}
	peersByGroup := map[string][]string{}
	for _, e := range exps {
		if e.ConflictGroup != "" {
			peersByGroup[e.ConflictGroup] = append(peersByGroup[e.ConflictGroup], e.UID)
		}
	}
	peersOf := func(e store.Experience) []string {
		if e.ConflictGroup == "" {
			return nil
		}
		var out []string
		for _, u := range peersByGroup[e.ConflictGroup] {
			if u != e.UID {
				out = append(out, u)
			}
		}
		return out
	}

	for _, e := range exps {
		if e.Outcome == "failed" {
			line := fmt.Sprintf("- %s: %s（试过，不行 · %s）", e.Title, trunc(e.Symptom, 120), e.UID)
			if !add(&donot, line, e.UID) {
				break
			}
			continue
		}
		block := fmtExpBlock(e, "see evidence chain", peersOf(e))
		if !add(&applies, block, e.UID) {
			break
		}
	}
	// Corpus goes last and only while 30% of the budget remains: an excerpt
	// must never displace a lesson.
	bgBudget := budget * 7 / 10
	for i, c := range chunks {
		if used > bgBudget {
			omitted += len(chunks) - i
			truncated = true
			break
		}
		if !add(&bg, fmtChunkLine(sources[c.SourceID], c), c.UID) {
			break
		}
	}

	var b strings.Builder
	if len(prefs) > 0 {
		b.WriteString("## Preferences\n")
		b.WriteString(strings.Join(prefs, "\n"))
		b.WriteByte('\n')
	}
	if len(applies) > 0 {
		if b.Len() > 0 {
			b.WriteByte('\n')
		}
		b.WriteString("## Applies\n")
		b.WriteString(strings.Join(applies, "\n"))
		b.WriteByte('\n')
	}
	if len(donot) > 0 {
		if b.Len() > 0 {
			b.WriteByte('\n')
		}
		b.WriteString("## Do not use\n")
		b.WriteString(strings.Join(donot, "\n"))
		b.WriteByte('\n')
	}
	if len(bg) > 0 {
		if b.Len() > 0 {
			b.WriteByte('\n')
		}
		b.WriteString("## Background\n")
		b.WriteString(strings.Join(bg, "\n"))
		b.WriteByte('\n')
	}
	if truncated {
		b.WriteString(fmt.Sprintf("\n_Omitted %d items; call mem_get for individual entries._\n", omitted))
	}
	if b.Len() == 0 {
		b.WriteString("_No matching memory or experience._\n")
	}
	return b.String(), uids, truncated, omitted
}

func sectionCounts(pack string) []SectionCount {
	names := []string{"preferences", "applies", "do_not_use", "background"}
	heads := []string{"## Preferences", "## Applies", "## Do not use", "## Background"}
	var out []SectionCount
	for i, h := range heads {
		count := 0
		if idx := strings.Index(pack, h); idx >= 0 {
			rest := pack[idx+len(h):]
			end := len(rest)
			for _, other := range heads {
				if j := strings.Index(rest, other); j >= 0 && j < end {
					end = j
				}
			}
			section := rest[:end]
			if names[i] == "applies" {
				count = strings.Count(section, "\n### ")
			} else {
				count = strings.Count(section, "\n- ")
			}
		}
		out = append(out, SectionCount{Name: names[i], Count: count})
	}
	return out
}

func (s *Service) hydrateChunks(ctx context.Context, cands []store.Candidate, max, maxPerSource int) []store.Chunk {
	ids := ownerIDs(cands, "chunk")
	if len(ids) == 0 {
		return nil
	}
	got, err := s.Store.ListActiveChunksByIDs(ctx, ids)
	if err != nil {
		return nil
	}
	order := map[int64]int{}
	for _, c := range cands {
		if _, ok := order[c.OwnerID]; !ok {
			order[c.OwnerID] = len(order)
		}
	}
	sort.SliceStable(got, func(i, j int) bool { return order[got[i].ID] < order[got[j].ID] })

	out := make([]store.Chunk, 0, max)
	perSource := map[int64]int{}
	for _, c := range got {
		if len(out) >= max {
			break
		}
		if perSource[c.SourceID] >= maxPerSource {
			continue
		}
		perSource[c.SourceID]++
		out = append(out, c)
	}
	return out
}

func (s *Service) sourcesFor(ctx context.Context, chunks []store.Chunk) map[int64]store.Source {
	out := map[int64]store.Source{}
	if len(chunks) == 0 {
		return out
	}
	seen := map[int64]bool{}
	var ids []int64
	for _, c := range chunks {
		if !seen[c.SourceID] {
			seen[c.SourceID] = true
			ids = append(ids, c.SourceID)
		}
	}
	got, err := s.Store.ListSourcesByIDs(ctx, ids)
	if err != nil {
		return out
	}
	for _, src := range got {
		out[src.ID] = src
	}
	return out
}

func fmtChunkLine(src store.Source, c store.Chunk) string {
	title := src.Title
	if title == "" {
		title = "untitled source"
	}
	var b strings.Builder
	b.WriteString("- 《" + title + "》")
	if c.Heading != "" {
		b.WriteString(" §" + c.Heading)
	}
	b.WriteString(" — " + trunc(oneLine(c.Text), chunkExcerptRunes))
	b.WriteString(" (" + c.UID + ")")
	return b.String()
}

func oneLine(s string) string {
	return strings.Join(strings.Fields(strings.ReplaceAll(s, "\n", " ")), " ")
}

// clusterByGroup keeps members of one conflict group adjacent, so a split pair
// is read as a pair instead of two unrelated paragraphs. Stable: it only moves
// group siblings up next to their first occurrence.
func clusterByGroup(exps []store.Experience) []store.Experience {
	if len(exps) < 2 {
		return exps
	}
	seen := map[string]bool{}
	out := make([]store.Experience, 0, len(exps))
	for i, e := range exps {
		if e.ConflictGroup == "" {
			out = append(out, e)
			continue
		}
		if seen[e.ConflictGroup] {
			continue
		}
		seen[e.ConflictGroup] = true
		out = append(out, e)
		for j := i + 1; j < len(exps); j++ {
			if exps[j].ConflictGroup == e.ConflictGroup {
				out = append(out, exps[j])
			}
		}
	}
	return out
}
