import Link from "next/link";

import { RegisterOrgForm } from "@/components/register-org-form";

export default function AdminRegisterPage() {
  return (
    <RegisterOrgForm
      heading="Новая организация"
      description="Создайте организацию, первого администратора и пароль. После этого можно входить и по magic-link, и по паролю."
      footer="Внутренний адрес организации создаётся автоматически из названия."
      extraFooter={
        <Link
          href="/admin/login"
          className="font-medium text-zinc-700 underline decoration-zinc-300 underline-offset-4 hover:text-zinc-900"
        >
          Уже есть организация? Войти
        </Link>
      }
    />
  );
}
