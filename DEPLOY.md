# Деплой UniXabar на бесплатный сервер 24/7

## Какой хостинг выбрать

Боту нужны две вещи: процесс должен работать постоянно (polling) и файл `bot_database.db` не должен пропадать.

| Вариант | 24/7 | База сохраняется | Итог |
|---|---|---|---|
| **Oracle Cloud Always Free** (VM) | да | да | **рекомендую** |
| Google Cloud e2-micro (Free Tier) | да | да | тоже подходит, регионы только в США |
| Render / Koyeb free | засыпает | диск стирается | не подходит, база пропадёт |
| PythonAnywhere free | нет always-on задач | да | не подходит |

На Oracle Always Free бесплатно навсегда дают VM (Ampere A1, до 4 CPU / 24 ГБ RAM или 2× AMD micro).
Для регистрации нужна банковская карта (только для проверки, деньги не списываются, если не включать Pay-As-You-Go).

## 1. Создать сервер (Oracle Cloud)

1. Зарегистрироваться на https://www.oracle.com/cloud/free/
2. Compute → Instances → **Create instance**
   - Image: **Ubuntu 24.04** (или 22.04)
   - Shape: `VM.Standard.A1.Flex` (1 OCPU, 6 ГБ хватит с запасом) или `VM.Standard.E2.1.Micro`
   - SSH keys: **Save private key** (скачать ключ, например в `C:\Users\UserPC\.ssh\oracle.key`)
3. После создания скопировать **Public IP**.

Входящие порты открывать не нужно: бот сам ходит к Telegram (polling).

## 2. Залить бота на сервер (с Windows, PowerShell)

```powershell
scp -i $HOME\.ssh\oracle.key -r "C:\Users\UserPC\Desktop\Хакатон\unixabar_bot" ubuntu@<IP>:~/unixabar_bot
```

Файл `.env.txt` с токеном поедет вместе с папкой. Скрипт установки сам переименует его в `.env`.

## 3. Установить и запустить

```powershell
ssh -i $HOME\.ssh\oracle.key ubuntu@<IP>
```

На сервере:

```bash
cd ~/unixabar_bot
bash deploy/install.sh
```

Скрипт ставит Python, создаёт venv, устанавливает зависимости и регистрирует systemd-сервис `unixabar`.
Сервис сам стартует после перезагрузки сервера и перезапускается при падении.

## Управление

```bash
sudo journalctl -u unixabar -f      # логи в реальном времени
sudo systemctl restart unixabar     # перезапуск
sudo systemctl stop unixabar        # остановка
```

## Обновление кода

С Windows залить только новый `unix.py` и перезапустить:

```powershell
scp -i $HOME\.ssh\oracle.key "C:\Users\UserPC\Desktop\Хакатон\unixabar_bot\unix.py" ubuntu@<IP>:~/unixabar_bot/
ssh -i $HOME\.ssh\oracle.key ubuntu@<IP> "sudo systemctl restart unixabar"
```

## Бэкап базы

```powershell
scp -i $HOME\.ssh\oracle.key ubuntu@<IP>:~/unixabar_bot/bot_database.db .\backup.db
```

## Важно

- Бот должен работать **в одном месте**. Если он одновременно запущен на ноутбуке и на сервере, Telegram выдаст ошибку `Conflict: terminated by other getUpdates request`.
- Токен лежал в zip-архиве. Если архив кому-то пересылали, перевыпустите токен в @BotFather (`/revoke`) и обновите `.env` на сервере.
