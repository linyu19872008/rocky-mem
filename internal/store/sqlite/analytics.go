package sqlite

import (
	"context"

	"github.com/linyu19872008/rocky-mem/internal/store"
)

func (db *DB) AnalyticsSnapshot(ctx context.Context) (store.AnalyticsSnapshot, error) {
	var out store.AnalyticsSnapshot
	if err := db.q().QueryRowContext(ctx, `
		SELECT (SELECT COUNT(*) FROM memory WHERE status='active'),
		       (SELECT COUNT(*) FROM experience WHERE trust='active'),
		       (SELECT COUNT(*) FROM source WHERE status='active')`).
		Scan(&out.ActiveMemory, &out.ActiveExperience, &out.ActiveSource); err != nil {
		return out, err
	}

	rows, err := db.q().QueryContext(ctx, `
		SELECT trust, COUNT(*) FROM experience
		 WHERE trust NOT IN ('archived','falsified')
		 GROUP BY trust ORDER BY trust`)
	if err != nil {
		return out, err
	}
	for rows.Next() {
		var c store.TrustCount
		if err := rows.Scan(&c.Trust, &c.Count); err != nil {
			rows.Close()
			return out, err
		}
		out.Trust = append(out.Trust, c)
	}
	if err := rows.Close(); err != nil {
		return out, err
	}

	rows, err = db.q().QueryContext(ctx, `
		SELECT exp_type, COUNT(*) FROM experience
		 WHERE trust='active' GROUP BY exp_type ORDER BY exp_type`)
	if err != nil {
		return out, err
	}
	for rows.Next() {
		var c store.TypeCount
		if err := rows.Scan(&c.Type, &c.Count); err != nil {
			rows.Close()
			return out, err
		}
		out.Types = append(out.Types, c)
	}
	if err := rows.Close(); err != nil {
		return out, err
	}

	rows, err = db.q().QueryContext(ctx, `
		SELECT tag, SUM(n) FROM (
		  SELECT t.tag, COUNT(*) AS n
		    FROM tag t JOIN memory m ON m.id=t.owner_id
		   WHERE t.owner_type='memory' AND m.status='active'
		   GROUP BY t.tag
		  UNION ALL
		  SELECT t.tag, COUNT(*) AS n
		    FROM tag t JOIN experience e ON e.id=t.owner_id
		   WHERE t.owner_type='experience' AND e.trust='active'
		   GROUP BY t.tag
		) GROUP BY tag ORDER BY SUM(n) DESC, tag ASC LIMIT 12`)
	if err != nil {
		return out, err
	}
	for rows.Next() {
		var c store.TagCount
		if err := rows.Scan(&c.Tag, &c.Count); err != nil {
			rows.Close()
			return out, err
		}
		out.Tags = append(out.Tags, c)
	}
	return out, rows.Close()
}

func (db *DB) AnalyticsCreated(ctx context.Context, from, to int64) ([]store.CreatedEvent, error) {
	rows, err := db.q().QueryContext(ctx, `
		SELECT created_at, 'memory' FROM memory WHERE created_at>=? AND created_at<?
		UNION ALL
		SELECT t_created, 'experience' FROM experience WHERE t_created>=? AND t_created<?
		UNION ALL
		SELECT created_at, 'source' FROM source WHERE created_at>=? AND created_at<?
		ORDER BY 1`, from, to, from, to, from, to)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []store.CreatedEvent
	for rows.Next() {
		var e store.CreatedEvent
		if err := rows.Scan(&e.TS, &e.Kind); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}
