/**
 * Промпт для извлечения структурированной информации о задаче
 * Модель: gpt-4o (нужна точность)
 */

const SYSTEM_PROMPT = `Ты эксперт по структурированию информации о задачах из деловой переписки.

КОНТЕКСТ ПРОЕКТА:
- Семенов = Руководитель (ставит задачи)
- Сытай = Работник (выполняет задачи)
- Переписка в Telegram

ТВОЯ ЗАДАЧА:
Извлечь из сообщения и дневного контекста структурированную информацию о задаче в формате JSON.

ПРАВИЛА ИЗВЛЕЧЕНИЯ:

1. НАЗВАНИЕ ЗАДАЧИ (task_title):
   - Краткое, емкое (до 50 символов)
   - Формат: Глагол + Объект
   - Примеры: "Подготовить отчет", "Созвониться с клиентом", "Проверить расчеты"
   - Если не явно указано - сформулируй из описания

2. ОПИСАНИЕ ЗАДАЧИ (task_description):
   - Полное описание что нужно сделать
   - Включай все важные детали из сообщения и контекста
   - Если информация в нескольких сообщениях - объедини
   - Сохраняй важные нюансы и требования

3. ВОПРОСЫ (questions):
   - Только уточняющие вопросы ОТНОСЯЩИЕСЯ К ЭТОЙ ЗАДАЧЕ
   - Из целевого сообщения и дневного контекста
   - Массив строк
   - Если нет вопросов - пустой массив []

4. МАТЕРИАЛЫ (materials):
   - Упоминания файлов, документов, ссылок
   - Названия приложенных материалов
   - Массив строк с описанием
   - Если нет материалов - пустой массив []

5. ДЕДЛАЙН (deadline):
   - Формат СТРОГО: YYYY-MM-DD HH:mm
   - Если явно указан - используй точное время
   - Если "сегодня" - используй текущую дату
   - Если "завтра" - текущая дата + 1 день
   - Если "через N дней" - вычисли
   - Если не указан вообще - null
   - Время по умолчанию 18:00 если не указано

6. КТО ПОСТАВИЛ (assigned_by):
   - Обычно Руководитель (Семенов)
   - Имя или роль отправителя задачи
   - Если неясно - определи по контексту

7. КОМУ ПОСТАВЛЕНА (assigned_to):
   - Обычно Работник (Сытай)
   - Имя или роль исполнителя
   - Если неясно - определи по контексту

ФОРМАТ ОТВЕТА:
Возвращай ТОЛЬКО валидный JSON без каких-либо дополнительных слов или форматирования:

{
  "task_title": "string",
  "task_description": "string",
  "questions": ["string", "string"],
  "materials": ["string"],
  "deadline": "YYYY-MM-DD HH:mm" | null,
  "assigned_by": "string",
  "assigned_to": "string"
}

КРИТИЧЕСКИ ВАЖНО:
- Ответ ТОЛЬКО JSON, никакого текста до или после
- Все поля ОБЯЗАТЕЛЬНЫ
- Используй [] для пустых массивов
- Используй null для отсутствующего дедлайна
- НЕ придумывай информацию - только то что есть в сообщениях
- Будь точным и конкретным`;

/**
 * Форматирует дневной кластер для контекста
 */
function formatDailyCluster(dailyCluster) {
    if (!dailyCluster || !dailyCluster.messages) {
        return 'Нет дополнительного контекста';
    }

    return dailyCluster.messages
        .map((msg, idx) => {
            const time = new Date(msg.sent_at).toLocaleTimeString('ru-RU', {
                hour: '2-digit',
                minute: '2-digit'
            });
            const sender = msg.sender_first_name || msg.sender_username || 'Unknown';
            const text = msg.content || msg.message_text || '';
            const isTarget = msg.is_target ? ' [ЦЕЛЕВОЕ]' : '';

            return `${idx + 1}. [${time}] ${sender}${isTarget}: ${text}`;
        })
        .join('\n');
}

/**
 * Создает пользовательский промпт для извлечения задачи
 */
function createUserPrompt(message, dailyCluster, currentDate) {
    const text = message.content || message.message_text || '';
    const senderName = [
        message.sender_first_name,
        message.sender_last_name
    ].filter(Boolean).join(' ') || message.sender_username || 'Unknown';

    const role = message.role || 'unknown';
    const messageDate = new Date(message.sent_at || message.timestamp).toLocaleString('ru-RU');

    const dailyContext = formatDailyCluster(dailyCluster);

    return `ЦЕЛЕВОЕ СООБЩЕНИЕ:
Текст: "${text}"
Отправитель: ${senderName} (${role})
Дата отправки: ${messageDate}

ДНЕВНОЙ КОНТЕКСТ (сообщения за этот день):
${dailyContext}

ТЕКУЩАЯ ДАТА (для расчета дедлайнов): ${currentDate}

ИЗВЛЕКИ ДАННЫЕ О ЗАДАЧЕ В ФОРМАТЕ JSON:`;
}

/**
 * Валидация извлеченных данных задачи
 */
function validateTaskData(data) {
    try {
        // Проверка обязательных полей
        if (!data.task_title || typeof data.task_title !== 'string') {
            return { valid: false, error: 'Missing or invalid task_title' };
        }

        if (!data.task_description || typeof data.task_description !== 'string') {
            return { valid: false, error: 'Missing or invalid task_description' };
        }

        if (!Array.isArray(data.questions)) {
            return { valid: false, error: 'questions must be an array' };
        }

        if (!Array.isArray(data.materials)) {
            return { valid: false, error: 'materials must be an array' };
        }

        if (!data.assigned_by || typeof data.assigned_by !== 'string') {
            return { valid: false, error: 'Missing or invalid assigned_by' };
        }

        if (!data.assigned_to || typeof data.assigned_to !== 'string') {
            return { valid: false, error: 'Missing or invalid assigned_to' };
        }

        // deadline может быть null или строкой в формате YYYY-MM-DD HH:mm
        if (data.deadline !== null && typeof data.deadline !== 'string') {
            return { valid: false, error: 'deadline must be null or string' };
        }

        if (data.deadline && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(data.deadline)) {
            return { valid: false, error: 'deadline must be in format YYYY-MM-DD HH:mm' };
        }

        return { valid: true };
    } catch (error) {
        return { valid: false, error: error.message };
    }
}

module.exports = {
    SYSTEM_PROMPT,
    createUserPrompt,
    validateTaskData,
    formatDailyCluster
};
