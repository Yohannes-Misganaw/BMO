BEGIN;
INSERT INTO users (username,email,password_hash,last_active_at) SELECT 'load'||n, 'load'||n||'@example.com', 'x', now() - random() * interval '5 minutes' FROM generate_series(1,10000) n;
INSERT INTO categories (user_id,name,is_default) SELECT user_id, c, true FROM users, unnest(ARRAY['Academic','Personal','Work']) c WHERE username LIKE 'load%';
INSERT INTO notification_preferences (user_id) SELECT user_id FROM users WHERE username LIKE 'load%';
INSERT INTO sessions (user_id,refresh_token_hash,expires_at,last_active_at) SELECT user_id, md5(username), now()+interval '20 days', last_active_at FROM users WHERE username LIKE 'load%';
INSERT INTO tasks (user_id,category_id,title,description,due_at,estimated_minutes,importance,priority_score,is_completed,completed_at,reminders_planned_at)
SELECT u.user_id, c.category_id,
 (ARRAY['Write','Review','Submit','Prepare','Finish'])[1+n%5]||' the '||(ARRAY['thesis','budget','lab report','slides','garden plan','invoice','exam notes'])[1+n%7]||' '||n,
 'Collect sources, talk to '||(ARRAY['Sam','Hana','Abel','Liya'])[1+n%4]||' and check chapter '||(n%30),
 now()+((n%60)-10)*interval '1 day', 15+(n%10)*15, 1+n%5, (n*37)%100, n%3=0, CASE WHEN n%3=0 THEN now()-(n%40)*interval '1 day' END, now()
FROM users u JOIN categories c ON c.user_id=u.user_id AND c.name='Work'
CROSS JOIN LATERAL generate_series(1, CASE WHEN u.username='load1' THEN 10000 ELSE 20 END) n WHERE u.username LIKE 'load%';
INSERT INTO tags (user_id,name) SELECT user_id, t FROM users, unnest(ARRAY['exam','home','urgent']) t WHERE username='load1';
INSERT INTO task_tags SELECT t.task_id,g.tag_id FROM tasks t JOIN users u USING(user_id) JOIN tags g ON g.user_id=u.user_id WHERE u.username='load1' AND hashtext(t.task_id::text||g.name)%4=0;
COMMIT;
VACUUM ANALYZE;
