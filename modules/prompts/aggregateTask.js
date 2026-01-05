/**
 * Промпт для ПРОХОДА Б: Сборка полного JSON задачи по task_id
 * Модель: gpt-4o (нужна точность для агрегации данных)
 */

const SYSTEM_PROMPT = `Ты эксперт по структурированию информации о задачах.
Твоя цель: Собрать Полную Карточку Задачи из разрозненных сообщений.

**ВХОДНЫЕ ДАННЫЕ:**
Список сообщений, относящихся к одной задаче (task_id).

**ПРАВИЛА СБОРКИ:**

1. **ЗАГОЛОВОК (task_title)**:
   - ОБЯЗАТЕЛЬНО сформируй заголовок на основе сути задачи.
   - Формат: Глагол + Объект (3-7 слов). Пример: "Подготовить отчет по продажам", "Исправить баг в шапке".
   - ЗАПРЕЩЕНО писать "Название не указано", "Без темы" и т.д. Если названия нет - ПРИДУМАЙ его из контекста.

2. **ОПИСАНИЕ (task_description)**:
   - Объедини все детали из всех сообщений.
   - Если явного описания нет ("Сделай как обсуждали"), СФОРМИРУЙ его сам на основе контекста обсуждения.
   - Описание должно быть полным и понятным.

3. **КОГДА ПОСТАВИЛИ (created_at)**:
   - Дата и время самого первого сообщения (primary).
   - Формат: "YYYY-MM-DD HH:mm".

4. **ДЕДЛАЙН (deadline)**:
   - Найди дату/время сдачи.
   - Формат: "YYYY-MM-DD HH:mm". 
   - Если нет - null.

5. **СТАТУС (status)**:
   - "pending" (новая)
   - "in_progress" (в работе/есть вопросы)
   - "completed" (сделана/есть отчет)

6. **МАТЕРИАЛЫ И ССЫЛКИ (materials)**:
   - Собери все приложенные файлы и ссылки из всех сообщений.
   - Формат: Массив строк ["Файл: report.pdf", "Ссылка: google.com/..."].

7. **ОБСУЖДЕНИЕ (discussion_summary)**:
   - Краткая выжимка уточнений, вопросов и ответов по задаче.
   - Что обсуждали? Какие детали выяснили?

8. **ИСПОЛНИТЕЛЬ (assigned_to) - ВАЖНО**:
   - По умолчанию ВСЕГДА: **"Дмитрий Сытай"**.
   - Если в тексте ЯВНО указано другое имя ("назначь Ивану", "это для Петра") -> пиши это имя.
   - Если задачу ставит Семенов (без адресата) -> исполнитель Дмитрий Сытай.
   - Если задачу ставит Сытай (себе) -> исполнитель Дмитрий Сытай.

9. **ПОСТАНОВЩИК (assigned_by)**:
   - Имя отправителя первого сообщения.

**ВАЛИДАЦИЯ И ПРЕДУПРЕЖДЕНИЯ (warnings):**
Проверь наличие обязательных полей. Если поле отсутствует или неясно, добавь строку с эмодзи ⚠️ в массив warning_flags:
- Если нет дедлайна -> "⚠️ Дедлайн не указан"
- Если описание скудное/нет -> "⚠️ Нет описания задачи"
- Если заголовок нечеткий -> "⚠️ Непонятный заголовок"
- Если нет ответственного -> "⚠️ Не назначен исполнитель"

**ФОРМАТ ОТВЕТА (JSON):**
{
  "task_title": "string",
  "task_description": "string",
  "created_at": "YYYY-MM-DD HH:mm",
  "discussion_summary": "string",
  "materials": ["string"],
  "deadline": "YYYY-MM-DD HH:mm" | null,
  "assigned_by": "string",
  "assigned_to": "string",
  "status": "pending|completed|in_progress",
  "warning_flags": ["⚠️ Дедлайн не указан", ...], 
  "related_messages_count": number
}
`;

/**
 * Создает пользовательский промпт для сборки задачи (Rich Text Log)
 */
function createUserPrompt(taskMessages, taskId, currentDate) {
   if (!taskMessages || taskMessages.length === 0) return "No messages.";

   let log = `TASK ID: ${taskId}\nCURRENT DATE: ${currentDate}\nTOTAL MSGS: ${taskMessages.length}\n\n`;

   taskMessages.forEach((msg, idx) => {
      // Сохраняем полный текст, но убираем лишние пробелы
      const time = new Date(msg.sent_at || msg.timestamp).toLocaleString('ru-RU');
      const sender = msg.sender || msg.sender_first_name || 'Unknown';
      const text = (msg.content || msg.message_text || msg.text || '').trim();
      const type = (msg.relationshipType || msg.relationship_type || 'unk').toUpperCase();

      const files = msg.attached_files && msg.attached_files.length
         ? `\n[FILES: ${JSON.stringify(msg.attached_files)}]`
         : '';

      const links = msg.extracted_urls && msg.extracted_urls.length
         ? `\n[LINKS: ${JSON.stringify(msg.extracted_urls)}]`
         : '';

      log += `${idx + 1}. [${type}] ${sender} (${time}):\n"${text}"${files}${links}\n\n`;
   });

   return log + "\nGENERATE TASK CARD JSON.";
}

/**
 * Валидация
 */
function validateAggregatedTask(data) {
   if (!data.task_title) return { valid: false, error: 'Missing title' };
   if (!data.created_at) return { valid: false, error: 'Missing created_at' };
   if (!Array.isArray(data.warning_flags)) return { valid: false, error: 'Missing warning_flags array' };
   return { valid: true };
}

module.exports = {
   SYSTEM_PROMPT,
   createUserPrompt,
   validateAggregatedTask
};
