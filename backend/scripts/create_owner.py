
from getpass import getpass

from sqlalchemy import select

from app.database import SessionLocal
from app.models.user import User
from app.security import hash_password


def main():
    print("\n=== ZQ Owner Account Setup ===\n")

    db = SessionLocal()

    try:
        existing_admin = db.scalar(
            select(User.id).where(User.role == "admin").limit(1)
        )

        if existing_admin is not None:
            print("An administrator account already exists.")
            print("No account was created.")
            return

        email = input("Enter your Owner email address: ").strip().lower()

        if not email or "@" not in email:
            print("Please enter a valid email address.")
            return

        existing_user = db.scalar(
            select(User.id).where(User.email == email)
        )

        if existing_user is not None:
            print("That email is already registered.")
            print("Please choose an email not used by another account.")
            return

        password = getpass("Create your Owner password: ")
        confirm_password = getpass("Confirm your Owner password: ")

        if len(password) < 12:
            print("Password must contain at least 12 characters.")
            return

        if len(password) > 128:
            print("Password must not exceed 128 characters.")
            return

        if password != confirm_password:
            print("The passwords do not match.")
            return

        owner = User(
            email=email,
            password_hash=hash_password(password),
            role="admin",
            account_status="active",
            is_email_verified=False,
        )

        db.add(owner)
        db.commit()

        print("\nOwner account created successfully.")
        print("You can now sign in through the ZQ login endpoint.")
        print("Keep your login details private.")

    except Exception:
        db.rollback()
        print("\nOwner account creation failed.")
        print("Check the backend configuration and try again.")

    finally:
        db.close()


if __name__ == "__main__":
    main()
