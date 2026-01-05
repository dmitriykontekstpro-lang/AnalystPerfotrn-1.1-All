-- Пример вставки тестовых данных для проверки работы приложения

INSERT INTO telegram_messages (message_text, timestamp, sender_id, sender_name, media_type, has_url)
VALUES
    ('Доброе утро! Как дела?', '2026-01-01 08:00:00+00', 'user_123', 'Иван', 'none', false),
    ('Привет! Всё отлично, вот фото с утренней прогулки', '2026-01-01 08:15:00+00', 'user_456', 'Мария', 'image', false),
    ('Смотри какую статью нашёл: https://example.com/article', '2026-01-01 09:30:00+00', 'user_123', 'Иван', 'none', true),
    ('Отличная статья! Кстати, я вчера видел похожее тут', '2026-01-01 10:00:00+00', 'user_456', 'Мария', 'none', false),
    ('Нужно обсудить план на неделю', '2026-01-01 14:00:00+00', 'user_789', 'Дмитрий', 'none', false),
    
    -- Сообщения на следующий день
    ('С добрым утром! Готов к новому дню', '2026-01-02 07:30:00+00', 'user_123', 'Иван', 'none', false),
    ('Утро! Вот документ по вчерашнему обсуждению', '2026-01-02 09:00:00+00', 'user_789', 'Дмитрий', 'document', false),
    ('Спасибо! Смотрю', '2026-01-02 09:15:00+00', 'user_456', 'Мария', 'none', false),
    
    -- Сообщения на третий день
    ('Доброе утро, друзья! Как настроение?', '2026-01-03 08:00:00+00', 'user_456', 'Мария', 'none', false),
    ('Всё супер! Вот видео с вчера: https://youtube.com/watch?v=test', '2026-01-03 10:30:00+00', 'user_123', 'Иван', 'video', true);

-- Проверка вставки
SELECT COUNT(*) as total_messages FROM telegram_messages;
SELECT sender_name, COUNT(*) as message_count 
FROM telegram_messages 
GROUP BY sender_name 
ORDER BY message_count DESC;
