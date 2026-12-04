package core

import (
	"context"
	"sort"
	"strconv"
	"strings"

	"github.com/linyu19872008/rocky-mem/internal/store"
)

// MapInput filters the read-only knowledge map. It intentionally has no write
// path and no raw text: the map is a structural view of the ledger.
type MapInput struct {
	Kind     string  `json:"kind,omitempty"`
	Trust    string  `json:"trust,omitempty"`
	Q        string  `json:"q,omitempty"`
	Tag      string  `json:"tag,omitempty"`
	Projects []int64 `json:"projects,omitempty"`
	Limit    int     `json:"limit,omitempty"`
}

type MapNode struct {
	UID            string         `json:"uid"`
	Kind           string         `json:"kind"`
	Title          string         `json:"title"`
	Project        string         `json:"project,omitempty"`
	ProjectName    string         `json:"project_name,omitempty"`
	ExpType        string         `json:"exp_type,omitempty"`
	Trust          string         `json:"trust,omitempty"`
	Outcome        string         `json:"outcome,omitempty"`
	MemType        string         `json:"mem_type,omitempty"`
	Pinned         bool           `json:"pinned,omitempty"`
	Confidence     float64        `json:"confidence,omitempty"`
	Evidence       int            `json:"evidence"`
	Channels       map[string]int `json:"channels,omitempty"`
	Tags           []string       `json:"tags,omitempty"`
	UseCount       int            `json:"use_count,omitempty"`
	ConflictGroup  string         `json:"conflict_group,omitempty"`
	ConflictAction string         `json:"conflict_action,omitempty"`
	ConflictKept   string         `json:"conflict_kept,omitempty"`
}

type MapTag struct {
	Tag   string `json:"tag"`
	Count int    `json:"count"`
}

type MapEdge struct {
	Source string `json:"source"`
	Target string `json:"target"`
	Kind   string `json:"kind"`
}

type MapStats struct {
	Entries     int `json:"entries"`
	Experiences int `json:"experiences"`
	Memories    int `json:"memories"`
	Projects    int `json:"projects"`
	Evidence    int `json:"evidence"`
	Tags        int `json:"tags"`
	Conflicts   int `json:"conflicts"`
	Links       int `json:"links"`
	Corpus      int `json:"corpus"`
	Vectors     int `json:"vectors"`
}

type MapResult struct {
	Nodes     []MapNode `json:"nodes"`
	Tags      []MapTag  `json:"tags"`
	Edges     []MapEdge `json:"edges"`
	Stats     MapStats  `json:"stats"`
	Truncated bool      `json:"truncated"`
	Total     int       `json:"total"`
}

// Map returns a fact-only graph: evidence is aggregated per entry, tags and
// scopes are structural edges, and conflict pairs are the only entry-to-entry
// contradiction edges. Raw evidence text is never returned.
func (s *Service) Map(ctx context.Context, in MapInput) (*MapResult, error) {
	limit := in.Limit
	if limit <= 0 {
		limit = 500
	}
	if limit > 2000 {
		limit = 2000
	}
	trusts := []string{"active", "proposed", "contested", "falsified"}
	if t := strings.TrimSpace(in.Trust); t != "" && t != "all" {
		trusts = []string{t}
	}
	exps, err := s.Store.ListExperiencesByTrust(ctx, trusts, 2000)
	if err != nil {
		return nil, err
	}
	mems, err := s.Store.ListAllActiveMemory(ctx)
	if err != nil {
		return nil, err
	}
	kind := strings.TrimSpace(in.Kind)
	if kind == "" {
		kind = "all"
	}
	q := strings.ToLower(strings.TrimSpace(in.Q))
	tagFilter := strings.TrimSpace(in.Tag)
	projectFilter := map[int64]bool{}
	for _, id := range in.Projects {
		projectFilter[id] = true
	}
	rawCache := map[int64]*store.Raw{}
	projectCache := map[int64]string{}
	nodes := make([]MapNode, 0, len(exps)+len(mems))
	linkCount := 0

	addProject := func(scope, ref string) (string, string) {
		if scope != "project" || ref == "" {
			return "", ""
		}
		id, err := strconv.ParseInt(ref, 10, 64)
		if err != nil {
			return "", ""
		}
		name, ok := projectCache[id]
		if !ok {
			if p, err := s.Store.GetProject(ctx, id); err == nil && p != nil {
				name = p.Name
			}
			projectCache[id] = name
		}
		return "p_" + ref, name
	}
	channels := func(ownerType string, ownerID int64) map[string]int {
		out := map[string]int{}
		evs, _ := s.Store.ListEvidence(ctx, ownerType, ownerID)
		for _, ev := range evs {
			raw := rawCache[ev.RawID]
			if raw == nil {
				if r, err := s.Store.GetRaw(ctx, ev.RawID); err == nil {
					raw = r
					rawCache[ev.RawID] = r
				}
			}
			ch := "agent"
			if raw != nil && raw.Channel != "" {
				ch = raw.Channel
			}
			out[ch]++
		}
		return out
	}
	keep := func(n MapNode) bool {
		if kind != "all" && n.Kind != kind {
			return false
		}
		if tagFilter != "" && !contains(n.Tags, tagFilter) {
			return false
		}
		if len(projectFilter) > 0 {
			if n.Project == "" {
				return false
			}
			id, _ := strconv.ParseInt(strings.TrimPrefix(n.Project, "p_"), 10, 64)
			if !projectFilter[id] {
				return false
			}
		}
		if q != "" {
			hay := strings.ToLower(n.Title + " " + n.ProjectName + " " + strings.Join(n.Tags, " "))
			if !strings.Contains(hay, q) {
				return false
			}
		}
		return true
	}

	for _, e := range exps {
		project, projectName := addProject(e.Scope, e.ScopeRef)
		tags, _ := s.Store.ListTags(ctx, "experience", e.ID)
		n := MapNode{
			UID: e.UID, Kind: "experience", Title: e.Title, Project: project,
			ProjectName: projectName, ExpType: e.ExpType, Trust: e.Trust,
			Outcome: e.Outcome, Confidence: e.Confidence, Tags: tags,
			UseCount: e.UseCount, ConflictGroup: e.ConflictGroup,
			Channels: channels("experience", e.ID),
		}
		n.Evidence = sumChannels(n.Channels)
		if !keep(n) {
			continue
		}
		nodes = append(nodes, n)
		if links, err := s.Store.ListLinks(ctx, "experience", e.ID); err == nil {
			linkCount += len(links)
		}
	}
	for _, m := range mems {
		project, projectName := addProject(m.Scope, m.ScopeRef)
		tags, _ := s.Store.ListTags(ctx, "memory", m.ID)
		n := MapNode{
			UID: m.UID, Kind: "memory", Title: m.Title, Project: project,
			ProjectName: projectName, MemType: m.MemType, Pinned: m.Pinned,
			Trust: "active", Tags: tags, UseCount: m.UseCount,
			Channels: channels("memory", m.ID),
		}
		n.Evidence = sumChannels(n.Channels)
		if !keep(n) {
			continue
		}
		nodes = append(nodes, n)
	}
	sort.Slice(nodes, func(i, j int) bool {
		if nodes[i].Evidence != nodes[j].Evidence {
			return nodes[i].Evidence > nodes[j].Evidence
		}
		return nodes[i].Title < nodes[j].Title
	})
	total := len(nodes)
	truncated := total > limit
	if truncated {
		nodes = nodes[:limit]
	}
	// conflict metadata
	groups := map[string][]int{}
	for i, n := range nodes {
		if n.ConflictGroup != "" {
			groups[n.ConflictGroup] = append(groups[n.ConflictGroup], i)
		}
	}
	conflicts := 0
	for group, idxs := range groups {
		if len(idxs) < 2 {
			continue
		}
		conflicts++
		res, _ := s.Store.LatestResolution(ctx, group)
		action, kept := "", ""
		if res != nil {
			action = res.Action
			for i := range nodes {
				if nodes[i].UID == nodes[idxs[0]].UID {
					continue
				}
			}
			// kept_id is an internal experience id; map it by matching the
			// resolution's kept title when available via the first node is not
			// reliable. The API exposes the action; UIs can link to the group.
			_ = kept
		}
		for _, i := range idxs {
			nodes[i].ConflictAction = action
		}
	}
	tagCounts := map[string]int{}
	for _, n := range nodes {
		for _, t := range n.Tags {
			tagCounts[t]++
		}
	}
	tags := make([]MapTag, 0, len(tagCounts))
	for t, c := range tagCounts {
		tags = append(tags, MapTag{Tag: t, Count: c})
	}
	sort.Slice(tags, func(i, j int) bool {
		if tags[i].Count != tags[j].Count {
			return tags[i].Count > tags[j].Count
		}
		return tags[i].Tag < tags[j].Tag
	})
	edges := make([]MapEdge, 0)
	nodeSet := map[string]bool{}
	for _, n := range nodes {
		nodeSet[n.UID] = true
		if n.Project != "" {
			edges = append(edges, MapEdge{Source: n.UID, Target: n.Project, Kind: "scoped_to"})
		}
		for _, t := range n.Tags {
			edges = append(edges, MapEdge{Source: n.UID, Target: "tag:" + t, Kind: "tagged"})
		}
	}
	for _, idxs := range groups {
		for i := 0; i < len(idxs); i++ {
			for j := i + 1; j < len(idxs); j++ {
				edges = append(edges, MapEdge{Source: nodes[idxs[i]].UID, Target: nodes[idxs[j]].UID, Kind: "contradicts"})
			}
		}
	}
	expCount, memCount := 0, 0
	projects := map[string]bool{}
	evidence := 0
	for _, n := range nodes {
		if n.Kind == "experience" {
			expCount++
		} else {
			memCount++
		}
		if n.Project != "" {
			projects[n.Project] = true
		}
		evidence += n.Evidence
	}
	return &MapResult{
		Nodes: nodes, Tags: tags, Edges: edges,
		Stats: MapStats{
			Entries: len(nodes), Experiences: expCount, Memories: memCount,
			Projects: len(projects), Evidence: evidence, Tags: len(tags),
			Conflicts: conflicts, Links: linkCount, Corpus: 0, Vectors: 0,
		},
		Truncated: truncated, Total: total,
	}, nil
}

func sumChannels(m map[string]int) int {
	n := 0
	for _, v := range m {
		n += v
	}
	return n
}

func contains(xs []string, want string) bool {
	for _, x := range xs {
		if x == want {
			return true
		}
	}
	return false
}
