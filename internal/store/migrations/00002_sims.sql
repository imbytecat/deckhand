-- +goose Up
-- Schema 3 adds phone numbers (SIM and eSIM cards) and brings every stored wallet to the exact shape
-- the server decodes: fields dropped earlier (cards[].art, templates[].checked) go, and missing or null
-- lists become empty ones. The version bump makes a tab still holding the old wallet get a conflict
-- on its next save instead of overwriting this one.
UPDATE wallets
SET version = version + 1, data = json_set(data,
  '$.schema', 3,
  '$.sims', json_array(),
  '$.cards', json((SELECT json_group_array(json_set(json_remove(c.value, '$.art'),
      '$.feeLog', CASE json_type(c.value, '$.feeLog') WHEN 'array' THEN json_extract(c.value, '$.feeLog') ELSE json_array() END) ORDER BY c.key)
    FROM json_each(wallets.data, '$.cards') AS c)),
  '$.bills', CASE json_type(data, '$.bills') WHEN 'array' THEN json_extract(data, '$.bills') ELSE json_array() END,
  '$.expenses', CASE json_type(data, '$.expenses') WHEN 'array' THEN json_extract(data, '$.expenses') ELSE json_array() END,
  '$.perks', json((SELECT json_group_array(json_set(p.value,
      '$.excluded', CASE json_type(p.value, '$.excluded') WHEN 'array' THEN json_extract(p.value, '$.excluded') ELSE json_array() END,
      '$.logs', CASE json_type(p.value, '$.logs') WHEN 'array' THEN json_extract(p.value, '$.logs') ELSE json_array() END) ORDER BY p.key)
    FROM json_each(wallets.data, '$.perks') AS p)),
  '$.templates', json((SELECT json_group_array(json_remove(t.value, '$.checked') ORDER BY t.key)
    FROM json_each(wallets.data, '$.templates') AS t)),
  '$.split', json_object(
    'enabled', json(CASE json_type(data, '$.split.enabled') WHEN 'true' THEN 'true' ELSE 'false' END),
    'people', CASE json_type(data, '$.split.people') WHEN 'array' THEN json_extract(data, '$.split.people') ELSE json_array() END,
    'settlements', CASE json_type(data, '$.split.settlements') WHEN 'array' THEN json_extract(data, '$.split.settlements') ELSE json_array() END))
WHERE json_valid(data) AND json_extract(data, '$.schema') = 2;
