FROM amazon/dynamodb-local:3.3.2
USER root
RUN mkdir -p /home/dynamodblocal/data && chown dynamodblocal /home/dynamodblocal/data
USER dynamodblocal
