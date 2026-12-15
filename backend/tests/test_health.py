
def test_application_homepage(client):
    response = client.get("/")

    assert response.status_code == 200

    data = response.json()

    assert data["application"] == "ZQ Health and Beauty"
    assert data["status"] == "operational"


def test_api_health(client):
    response = client.get("/api/health")

    assert response.status_code == 200

    data = response.json()

    assert data["status"] == "healthy"
    assert data["backend"] == "running"


def test_database_schema_can_be_created(test_engine):
    assert test_engine.dialect.name == "sqlite"
