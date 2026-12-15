
import { useEffect, useState } from "react";
import "./AccountPanel.css";

const TOKEN_KEY = "zq_customer_token";

const EMPTY_FORM = {
  first_name: "",
  last_name: "",
  email: "",
  phone_number: "",
  password: "",
};

const EMPTY_PROFILE = {
  first_name: "",
  last_name: "",
  email: "",
  phone_number: "",
};

const EMPTY_ADDRESS = {
  label: "home",
  recipient_name: "",
  phone_number: "",
  address_line1: "",
  address_line2: "",
  suburb: "",
  city: "",
  province: "Gauteng",
  postal_code: "",
  delivery_instructions: "",
};

const PROVINCES = [
  "Eastern Cape",
  "Free State",
  "Gauteng",
  "KwaZulu-Natal",
  "Limpopo",
  "Mpumalanga",
  "Northern Cape",
  "North West",
  "Western Cape",
];

async function sendRequest(endpoint, body = null, token = null, method = null) {
  const headers = {
    Accept: "application/json",
    "Content-Type": "application/json",
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`/api${endpoint}`, {
    method: method || (body ? "POST" : "GET"),
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      typeof data.detail === "string"
        ? data.detail
        : "Something went wrong. Please try again."
    );
  }

  return data;
}

export default function AccountPanel({ isOpen, onClose }) {
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState(EMPTY_FORM);
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(EMPTY_PROFILE);
  const [profileForm, setProfileForm] = useState(EMPTY_PROFILE);
  const [editingProfile, setEditingProfile] = useState(false);

  const [addresses, setAddresses] = useState([]);
  const [addressForm, setAddressForm] = useState(EMPTY_ADDRESS);
  const [editingAddressId, setEditingAddressId] = useState(null);
  const [showAddressForm, setShowAddressForm] = useState(false);

  const [loading, setLoading] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [checkingSession, setCheckingSession] = useState(false);
  const [loadingAddresses, setLoadingAddresses] = useState(false);
  const [addressSaving, setAddressSaving] = useState(false);
  const [deletingAddressId, setDeletingAddressId] = useState(null);

  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [addressMessage, setAddressMessage] = useState("");
  const [addressError, setAddressError] = useState("");

  async function loadProfile(token) {
    const result = await sendRequest(
      "/auth/me/profile",
      null,
      token
    );

    const customerProfile = {
      first_name: result.first_name || "",
      last_name: result.last_name || "",
      email: result.email || "",
      phone_number: result.phone_number || "",
    };

    setProfile(customerProfile);
    setProfileForm(customerProfile);

    return customerProfile;
  }

  async function loadAddresses(token) {
    setLoadingAddresses(true);
    setAddressError("");

    try {
      const result = await sendRequest(
        "/customer/addresses",
        null,
        token
      );

      setAddresses(Array.isArray(result) ? result : []);
      return result;
    } finally {
      setLoadingAddresses(false);
    }
  }

  useEffect(() => {
    if (!isOpen) return;

    const token = localStorage.getItem(TOKEN_KEY);

    if (!token) {
      setUser(null);
      setProfile(EMPTY_PROFILE);
      setProfileForm(EMPTY_PROFILE);
      setAddresses([]);
      return;
    }

    let cancelled = false;

    async function checkSession() {
      setCheckingSession(true);
      setError("");

      try {
        const account = await sendRequest(
          "/auth/me",
          null,
          token
        );

        if (account.role !== "customer") {
          throw new Error("This is not a customer account.");
        }

        const customerProfile = await sendRequest(
          "/auth/me/profile",
          null,
          token
        );

        if (cancelled) return;

        setUser(account);

        const details = {
          first_name: customerProfile.first_name || "",
          last_name: customerProfile.last_name || "",
          email: customerProfile.email || "",
          phone_number: customerProfile.phone_number || "",
        };

        setProfile(details);
        setProfileForm(details);

        try {
          const savedAddresses = await sendRequest(
            "/customer/addresses",
            null,
            token
          );

          if (!cancelled) {
            setAddresses(
              Array.isArray(savedAddresses) ? savedAddresses : []
            );
          }
        } catch (addressRequestError) {
          if (!cancelled) {
            setAddressError(addressRequestError.message);
          }
        }
      } catch (requestError) {
        if (!cancelled) {
          localStorage.removeItem(TOKEN_KEY);
          setUser(null);
          setProfile(EMPTY_PROFILE);
          setProfileForm(EMPTY_PROFILE);
          setAddresses([]);
          setError(
            requestError.message ||
            "Your session has expired. Please sign in again."
          );
        }
      } finally {
        if (!cancelled) {
          setCheckingSession(false);
        }
      }
    }

    checkSession();

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  function updateField(event) {
    const { name, value } = event.target;

    setForm((current) => ({
      ...current,
      [name]: value,
    }));
  }

  function updateProfileField(event) {
    const { name, value } = event.target;

    setProfileForm((current) => ({
      ...current,
      [name]: value,
    }));
  }

  function updateAddressField(event) {
    const { name, value } = event.target;

    setAddressForm((current) => ({
      ...current,
      [name]: value,
    }));
  }

  function switchMode(nextMode) {
    setMode(nextMode);
    setError("");
    setMessage("");
  }

  async function handleSubmit(event) {
    event.preventDefault();

    setLoading(true);
    setError("");
    setMessage("");

    try {
      if (mode === "register") {
        await sendRequest("/auth/register/customer", {
          first_name: form.first_name.trim(),
          last_name: form.last_name.trim(),
          email: form.email.trim(),
          phone_number: form.phone_number.trim() || null,
          password: form.password,
        });
      }

      const result = await sendRequest("/auth/login", {
        email: form.email.trim(),
        password: form.password,
      });

      if (result.user?.role !== "customer") {
        throw new Error(
          "This sign-in is for customer accounts. Please use the correct account portal."
        );
      }

      localStorage.setItem(TOKEN_KEY, result.access_token);
      setUser(result.user);

      await loadProfile(result.access_token);

      try {
        await loadAddresses(result.access_token);
      } catch (addressRequestError) {
        setAddressError(addressRequestError.message);
      }

      setForm(EMPTY_FORM);
      setEditingProfile(false);

      setMessage(
        mode === "register"
          ? "Your ZQ account has been created successfully."
          : "Welcome back to ZQ Health & Beauty."
      );
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  async function saveProfile(event) {
    event.preventDefault();

    const token = localStorage.getItem(TOKEN_KEY);

    if (!token) {
      setError("Your session has expired. Please sign in again.");
      return;
    }

    setProfileSaving(true);
    setError("");
    setMessage("");

    try {
      const updatedProfile = await sendRequest(
        "/auth/me/profile",
        {
          first_name: profileForm.first_name.trim(),
          last_name: profileForm.last_name.trim(),
          phone_number: profileForm.phone_number.trim() || null,
        },
        token,
        "PATCH"
      );

      const details = {
        first_name: updatedProfile.first_name || "",
        last_name: updatedProfile.last_name || "",
        email: updatedProfile.email || "",
        phone_number: updatedProfile.phone_number || "",
      };

      setProfile(details);
      setProfileForm(details);
      setEditingProfile(false);
      setMessage("Your profile has been updated successfully.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setProfileSaving(false);
    }
  }

  function cancelProfileEdit() {
    setProfileForm(profile);
    setEditingProfile(false);
    setError("");
    setMessage("");
  }

  function openNewAddressForm() {
    setAddressForm(EMPTY_ADDRESS);
    setEditingAddressId(null);
    setShowAddressForm(true);
    setAddressError("");
    setAddressMessage("");
  }

  function openEditAddressForm(address) {
    setAddressForm({
      label: address.label,
      recipient_name: address.recipient_name,
      phone_number: address.phone_number,
      address_line1: address.address_line1,
      address_line2: address.address_line2 || "",
      suburb: address.suburb,
      city: address.city,
      province: address.province,
      postal_code: address.postal_code,
      delivery_instructions: address.delivery_instructions || "",
    });

    setEditingAddressId(address.id);
    setShowAddressForm(true);
    setAddressError("");
    setAddressMessage("");
  }

  function cancelAddressForm() {
    setAddressForm(EMPTY_ADDRESS);
    setEditingAddressId(null);
    setShowAddressForm(false);
    setAddressError("");
  }

  async function saveAddress(event) {
    event.preventDefault();

    const token = localStorage.getItem(TOKEN_KEY);

    if (!token) {
      setAddressError("Your session has expired. Please sign in again.");
      return;
    }

    setAddressSaving(true);
    setAddressError("");
    setAddressMessage("");

    const payload = {
      label: addressForm.label,
      recipient_name: addressForm.recipient_name.trim(),
      phone_number: addressForm.phone_number.trim(),
      address_line1: addressForm.address_line1.trim(),
      address_line2: addressForm.address_line2.trim() || null,
      suburb: addressForm.suburb.trim(),
      city: addressForm.city.trim(),
      province: addressForm.province,
      postal_code: addressForm.postal_code.trim(),
      delivery_instructions:
        addressForm.delivery_instructions.trim() || null,
    };

    try {
      if (editingAddressId) {
        await sendRequest(
          `/customer/addresses/${editingAddressId}`,
          payload,
          token,
          "PATCH"
        );
      } else {
        await sendRequest(
          "/customer/addresses",
          payload,
          token,
          "POST"
        );
      }

      await loadAddresses(token);

      setShowAddressForm(false);
      setEditingAddressId(null);
      setAddressForm(EMPTY_ADDRESS);

      setAddressMessage(
        editingAddressId
          ? "Your delivery address has been updated."
          : "Your delivery address has been saved."
      );
    } catch (requestError) {
      setAddressError(requestError.message);
    } finally {
      setAddressSaving(false);
    }
  }

  async function makeDefaultAddress(addressId) {
    const token = localStorage.getItem(TOKEN_KEY);

    if (!token) {
      setAddressError("Your session has expired. Please sign in again.");
      return;
    }

    setAddressError("");
    setAddressMessage("");

    try {
      await sendRequest(
        `/customer/addresses/${addressId}/default`,
        null,
        token,
        "PUT"
      );

      await loadAddresses(token);
      setAddressMessage("Your default delivery address has been updated.");
    } catch (requestError) {
      setAddressError(requestError.message);
    }
  }

  async function deleteAddress(addressId) {
    const confirmed = window.confirm(
      "Are you sure you want to delete this delivery address?"
    );

    if (!confirmed) return;

    const token = localStorage.getItem(TOKEN_KEY);

    if (!token) {
      setAddressError("Your session has expired. Please sign in again.");
      return;
    }

    setDeletingAddressId(addressId);
    setAddressError("");
    setAddressMessage("");

    try {
      await sendRequest(
        `/customer/addresses/${addressId}`,
        null,
        token,
        "DELETE"
      );

      await loadAddresses(token);
      setAddressMessage("Your delivery address has been deleted.");
    } catch (requestError) {
      setAddressError(requestError.message);
    } finally {
      setDeletingAddressId(null);
    }
  }

  function signOut() {
    localStorage.removeItem(TOKEN_KEY);

    setUser(null);
    setProfile(EMPTY_PROFILE);
    setProfileForm(EMPTY_PROFILE);
    setForm(EMPTY_FORM);
    setAddresses([]);
    setAddressForm(EMPTY_ADDRESS);
    setMode("login");
    setEditingProfile(false);
    setShowAddressForm(false);
    setEditingAddressId(null);
    setAddressError("");
    setAddressMessage("");
    setError("");
    setMessage("You have signed out successfully.");
  }

  return (
    <div className="zq-account-overlay">
      <section
        className="zq-account-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="zq-account-title"
      >
        <button
          type="button"
          className="zq-account-close"
          onClick={onClose}
          aria-label="Close account panel"
        >
          {"\u00D7"}
        </button>

        <div className="zq-account-heading">
          <span className="eyebrow">ZQ HEALTH & BEAUTY</span>

          <h2 id="zq-account-title">
            {user
              ? "My ZQ Account"
              : mode === "login"
                ? "Welcome Back"
                : "Create Your Account"}
          </h2>

          <p>
            {user
              ? "Manage your personal information and delivery addresses."
              : "Your beauty and wellness journey starts here."}
          </p>
        </div>

        {checkingSession ? (
          <p className="zq-account-message">
            Checking your account...
          </p>
        ) : user ? (
          <div className="zq-account-profile">
            <div className="zq-account-avatar">
              {profile.first_name
                ? profile.first_name.charAt(0).toUpperCase()
                : user.email?.charAt(0).toUpperCase()}
            </div>

            {!editingProfile ? (
              <>
                <h3>
                  {profile.first_name} {profile.last_name}
                </h3>

                <p>Customer account</p>

                <div className="zq-profile-details">
                  <div>
                    <span>First Name</span>
                    <strong>{profile.first_name || "Not provided"}</strong>
                  </div>

                  <div>
                    <span>Last Name</span>
                    <strong>{profile.last_name || "Not provided"}</strong>
                  </div>

                  <div>
                    <span>Email Address</span>
                    <strong>{profile.email}</strong>
                  </div>

                  <div>
                    <span>Phone Number</span>
                    <strong>{profile.phone_number || "Not provided"}</strong>
                  </div>

                  <div>
                    <span>Account Status</span>
                    <strong>{user.account_status}</strong>
                  </div>
                </div>

                <button
                  type="button"
                  className="zq-account-submit"
                  onClick={() => {
                    setProfileForm(profile);
                    setEditingProfile(true);
                    setError("");
                    setMessage("");
                  }}
                >
                  Edit My Profile
                </button>
              </>
            ) : (
              <form
                className="zq-account-form"
                onSubmit={saveProfile}
              >
                <h3>Edit My Profile</h3>

                <label>
                  First Name
                  <input
                    name="first_name"
                    value={profileForm.first_name}
                    onChange={updateProfileField}
                    autoComplete="given-name"
                    maxLength={100}
                    required
                  />
                </label>

                <label>
                  Last Name
                  <input
                    name="last_name"
                    value={profileForm.last_name}
                    onChange={updateProfileField}
                    autoComplete="family-name"
                    maxLength={100}
                    required
                  />
                </label>

                <label>
                  Email Address
                  <input
                    value={profile.email}
                    type="email"
                    disabled
                  />
                </label>

                <label>
                  Phone Number
                  <input
                    name="phone_number"
                    type="tel"
                    value={profileForm.phone_number}
                    onChange={updateProfileField}
                    autoComplete="tel"
                    maxLength={30}
                  />
                </label>

                <p className="zq-account-hint">
                  Your registered email address cannot currently be changed here.
                </p>

                {error && (
                  <p className="zq-account-error" role="alert">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  className="zq-account-submit"
                  disabled={profileSaving}
                >
                  {profileSaving ? "Saving..." : "Save Changes"}
                </button>

                <button
                  type="button"
                  className="zq-account-secondary"
                  onClick={cancelProfileEdit}
                  disabled={profileSaving}
                >
                  Cancel
                </button>
              </form>
            )}

            {!editingProfile && (
              <section className="zq-address-section">
                <div className="zq-address-heading">
                  <div>
                    <h3>Delivery Addresses</h3>
                    <p>Manage where you would like your orders delivered.</p>
                  </div>

                  <button
                    type="button"
                    className="zq-address-add"
                    onClick={openNewAddressForm}
                  >
                    + Add
                  </button>
                </div>

                {addressMessage && (
                  <p className="zq-account-success" role="status">
                    {addressMessage}
                  </p>
                )}

                {addressError && (
                  <p className="zq-account-error" role="alert">
                    {addressError}
                  </p>
                )}

                {loadingAddresses ? (
                  <p className="zq-account-message">
                    Loading your delivery addresses...
                  </p>
                ) : addresses.length === 0 ? (
                  <div className="zq-address-empty">
                    <span className="zq-address-empty-icon">⌖</span>
                    <strong>No delivery addresses yet</strong>
                    <p>
                      Add an address to make future deliveries easier.
                    </p>
                  </div>
                ) : (
                  <div className="zq-address-list">
                    {addresses.map((address) => (
                      <article
                        className="zq-address-card"
                        key={address.id}
                      >
                        <div className="zq-address-card-heading">
                          <strong>
                            {address.label.charAt(0).toUpperCase() +
                              address.label.slice(1)}
                          </strong>

                          {address.is_default && (
                            <span className="zq-address-default">
                              Default
                            </span>
                          )}
                        </div>

                        <div className="zq-address-card-details">
                          <strong>{address.recipient_name}</strong>
                          <span>{address.phone_number}</span>
                          <span>{address.address_line1}</span>

                          {address.address_line2 && (
                            <span>{address.address_line2}</span>
                          )}

                          <span>
                            {address.suburb}, {address.city}
                          </span>

                          <span>
                            {address.province}, {address.postal_code}
                          </span>

                          {address.delivery_instructions && (
                            <p>
                              <strong>Instructions:</strong>{" "}
                              {address.delivery_instructions}
                            </p>
                          )}
                        </div>

                        <div className="zq-address-actions">
                          <button
                            type="button"
                            onClick={() => openEditAddressForm(address)}
                          >
                            Edit
                          </button>

                          {!address.is_default && (
                            <button
                              type="button"
                              onClick={() => makeDefaultAddress(address.id)}
                            >
                              Set as Default
                            </button>
                          )}

                          <button
                            type="button"
                            className="zq-address-delete"
                            onClick={() => deleteAddress(address.id)}
                            disabled={deletingAddressId === address.id}
                          >
                            {deletingAddressId === address.id
                              ? "Deleting..."
                              : "Delete"}
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                )}

                {showAddressForm && (
                  <form
                    className="zq-account-form zq-address-form"
                    onSubmit={saveAddress}
                  >
                    <h3>
                      {editingAddressId
                        ? "Edit Delivery Address"
                        : "Add Delivery Address"}
                    </h3>

                    <label>
                      Address Label
                      <select
                        name="label"
                        value={addressForm.label}
                        onChange={updateAddressField}
                        required
                      >
                        <option value="home">Home</option>
                        <option value="work">Work</option>
                        <option value="other">Other</option>
                      </select>
                    </label>

                    <label>
                      Recipient Name
                      <input
                        name="recipient_name"
                        value={addressForm.recipient_name}
                        onChange={updateAddressField}
                        autoComplete="name"
                        maxLength={200}
                        required
                      />
                    </label>

                    <label>
                      Contact Number
                      <input
                        name="phone_number"
                        type="tel"
                        value={addressForm.phone_number}
                        onChange={updateAddressField}
                        autoComplete="tel"
                        maxLength={30}
                        required
                      />
                    </label>

                    <label>
                      Street Address
                      <input
                        name="address_line1"
                        value={addressForm.address_line1}
                        onChange={updateAddressField}
                        autoComplete="address-line1"
                        maxLength={255}
                        required
                      />
                    </label>

                    <label>
                      Unit, Building or Complex (Optional)
                      <input
                        name="address_line2"
                        value={addressForm.address_line2}
                        onChange={updateAddressField}
                        autoComplete="address-line2"
                        maxLength={255}
                      />
                    </label>

                    <label>
                      Suburb
                      <input
                        name="suburb"
                        value={addressForm.suburb}
                        onChange={updateAddressField}
                        autoComplete="address-level3"
                        maxLength={150}
                        required
                      />
                    </label>

                    <label>
                      City or Town
                      <input
                        name="city"
                        value={addressForm.city}
                        onChange={updateAddressField}
                        autoComplete="address-level2"
                        maxLength={150}
                        required
                      />
                    </label>

                    <label>
                      Province
                      <select
                        name="province"
                        value={addressForm.province}
                        onChange={updateAddressField}
                        required
                      >
                        {PROVINCES.map((province) => (
                          <option key={province} value={province}>
                            {province}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label>
                      Postal Code
                      <input
                        name="postal_code"
                        value={addressForm.postal_code}
                        onChange={updateAddressField}
                        autoComplete="postal-code"
                        maxLength={20}
                        required
                      />
                    </label>

                    <label>
                      Delivery Instructions (Optional)
                      <textarea
                        name="delivery_instructions"
                        value={addressForm.delivery_instructions}
                        onChange={updateAddressField}
                        rows={3}
                        maxLength={1000}
                        placeholder="Any helpful information for the delivery person..."
                      />
                    </label>

                    {addressError && (
                      <p className="zq-account-error" role="alert">
                        {addressError}
                      </p>
                    )}

                    <button
                      type="submit"
                      className="zq-account-submit"
                      disabled={addressSaving}
                    >
                      {addressSaving
                        ? "Saving..."
                        : editingAddressId
                          ? "Save Address Changes"
                          : "Save Delivery Address"}
                    </button>

                    <button
                      type="button"
                      className="zq-account-secondary"
                      onClick={cancelAddressForm}
                      disabled={addressSaving}
                    >
                      Cancel
                    </button>
                  </form>
                )}
              </section>
            )}

            <button
              type="button"
              className="zq-account-secondary"
              onClick={signOut}
            >
              Sign Out
            </button>
          </div>
        ) : (
          <>
            <div className="zq-account-tabs">
              <button
                type="button"
                className={mode === "login" ? "active" : ""}
                onClick={() => switchMode("login")}
              >
                Sign In
              </button>

              <button
                type="button"
                className={mode === "register" ? "active" : ""}
                onClick={() => switchMode("register")}
              >
                Create Account
              </button>
            </div>

            <form
              className="zq-account-form"
              onSubmit={handleSubmit}
            >
              {mode === "register" && (
                <>
                  <label>
                    First Name
                    <input
                      name="first_name"
                      value={form.first_name}
                      onChange={updateField}
                      autoComplete="given-name"
                      required
                      maxLength={100}
                    />
                  </label>

                  <label>
                    Last Name
                    <input
                      name="last_name"
                      value={form.last_name}
                      onChange={updateField}
                      autoComplete="family-name"
                      required
                      maxLength={100}
                    />
                  </label>

                  <label>
                    Phone Number (Optional)
                    <input
                      name="phone_number"
                      type="tel"
                      value={form.phone_number}
                      onChange={updateField}
                      autoComplete="tel"
                      maxLength={30}
                    />
                  </label>
                </>
              )}

              <label>
                Email Address
                <input
                  name="email"
                  type="email"
                  value={form.email}
                  onChange={updateField}
                  autoComplete="email"
                  required
                />
              </label>

              <label>
                Password
                <input
                  name="password"
                  type="password"
                  value={form.password}
                  onChange={updateField}
                  autoComplete={
                    mode === "register"
                      ? "new-password"
                      : "current-password"
                  }
                  minLength={mode === "register" ? 12 : 1}
                  maxLength={128}
                  required
                />
              </label>

              {mode === "register" && (
                <p className="zq-account-hint">
                  Your password must contain at least 12 characters.
                </p>
              )}

              {error && (
                <p className="zq-account-error" role="alert">
                  {error}
                </p>
              )}

              {message && (
                <p className="zq-account-success" role="status">
                  {message}
                </p>
              )}

              <button
                type="submit"
                className="zq-account-submit"
                disabled={loading}
              >
                {loading
                  ? "Please wait..."
                  : mode === "login"
                    ? "Sign In"
                    : "Create My Account"}
              </button>
            </form>

            <p className="zq-account-switch">
              {mode === "login" && "New to ZQ? "}
              {mode === "login" && (
                <button
                  type="button"
                  onClick={() => switchMode("register")}
                >
                  Create an account
                </button>
              )}
            </p>
          </>
        )}

        {message && user && (
          <p className="zq-account-success" role="status">
            {message}
          </p>
        )}

        {error && user && !editingProfile && (
          <p className="zq-account-error" role="alert">
            {error}
          </p>
        )}
      </section>
    </div>
  );
}
