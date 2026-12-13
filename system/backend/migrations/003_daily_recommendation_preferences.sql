ALTER TABLE notification_preferences
  ADD COLUMN daily_recommendation_time TIME NOT NULL DEFAULT '07:00',
  ADD COLUMN daily_focus_minutes INTEGER NOT NULL DEFAULT 240 CHECK (daily_focus_minutes BETWEEN 15 AND 1440);
