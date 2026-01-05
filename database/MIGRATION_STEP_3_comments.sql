-- МИГРАЦИЯ 3: Добавление комментариев
-- Выполните ПОСЛЕ успешного выполнения STEP 2

COMMENT ON COLUMN telegram_messages.message_type IS 
'AI-классифицированный тип сообщения: Вопрос, Ответ, Задача, Реплика, Развернутый ответ, Отчет о выполнении задачи, Материалы к задаче, Мнение, Предложение';

COMMENT ON COLUMN telegram_messages.task_id IS 
'Уникальный ID задачи, связывающий все сообщения относящиеся к одной задаче (формат: TASK-YYYYMMDD-XXXX)';

COMMENT ON COLUMN telegram_messages.relationship_type IS 
'Тип связи сообщения с задачей: primary (основное), clarification (уточнение), materials (материалы), report (отчет), question (вопрос)';

COMMENT ON COLUMN telegram_messages.task_data IS 
'Структурированные данные о задаче (JSON): task_title, task_description, questions[], materials[], deadline, assigned_by, assigned_to, status';
