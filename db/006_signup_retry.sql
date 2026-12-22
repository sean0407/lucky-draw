-- 報名成功但回應沒送到時，同一台裝置重送可以拿回原本的編號。只存隨機代碼的雜湊
alter table signups add column retry_hash text;
